import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildSemesterArchiveSnapshot,
  computeCumulativeAcademicSummary,
  computeTermAcademicSummary,
  formatSemesterCodeLabel,
  resolveAutoSemesterRollover,
  upsertSemesterArchive,
} from '../academicCredits.ts';

function makeCourse(overrides) {
  return {
    id: 'c1',
    name: '民法総則',
    prof: '山田',
    room: '法文101',
    day: 0,
    period: 1,
    credits: 2,
    grade: 'A',
    colorIdx: 0,
    absences: 0,
    examInfo: '',
    reviews: [],
    ...overrides,
  };
}

function makeSettings(overrides = {}) {
  return {
    gpaScale: '4.0',
    requiredTotalCredits: 124,
    capLimit: 24,
    targetGpa: 3.5,
    priorGpa: 0,
    earnedByCategory: {
      教養: 0,
      外国語: 0,
      専門必修: 0,
      専門選択: 0,
      自由: 0,
    },
    ...overrides,
  };
}

test('computeTermAcademicSummary excludes F from earned credits while counting it in CAP & GPA, and counts P in earned credits only', () => {
  const courses = [
    makeCourse({ id: 'c1', credits: 4, grade: 'S' }), // 4.0 * 4 = 16
    makeCourse({ id: 'c2', credits: 2, grade: 'F' }), // 0.0 * 2 = 0 (failed -> excluded from passedCredits)
    makeCourse({ id: 'c3', credits: 2, grade: 'P', passFail: true }), // Pass -> counted in passedCredits, excluded from GPA
  ];

  const summary = computeTermAcademicSummary(courses, '4.0');
  assert.equal(summary.registeredCredits, 8);
  assert.equal(summary.passedCredits, 6);
  assert.equal(summary.failedCredits, 2);
  assert.equal(summary.gpaCredits, 6);
  assert.equal(Number(summary.termGpa.toFixed(2)), 2.67);
});

test('upsertSemesterArchive replaces same semester in place and computeCumulativeAcademicSummary avoids double counting current semester', () => {
  const courses = [
    makeCourse({ id: 'c1', credits: 4, grade: 'S' }),
    makeCourse({ id: 'c2', credits: 2, grade: 'A' }),
  ];
  const settings = makeSettings({
    earnedByCategory: { 教養: 20, 外国語: 0, 専門必修: 0, 専門選択: 0, 自由: 0 },
    priorGpa: 3.0,
  });

  // Before archiving 2026-fall: base 20 + current 6 = 26 projected
  const before = computeCumulativeAcademicSummary({
    courses,
    settings,
    semesterArchives: [],
    currentSemesterCode: '2026-fall',
  });
  assert.equal(before.earnedTotal, 20);
  assert.equal(before.projectedTotal, 26);
  assert.equal(before.currentSemesterArchived, false);

  // Archive 2026-fall -> earnedTotal jumps to 26, projectedTotal stays 26 (no double counting!)
  const snap1 = buildSemesterArchiveSnapshot({
    semesterCode: '2026-fall',
    courses,
    gpaScale: '4.0',
  });
  const archives1 = upsertSemesterArchive([], snap1);
  assert.equal(archives1.length, 1);
  assert.equal(archives1[0].semesterLabel, '2026年度 秋学期');
  assert.equal(archives1[0].earnedCredits, 6);

  const after = computeCumulativeAcademicSummary({
    courses,
    settings,
    semesterArchives: archives1,
    currentSemesterCode: '2026-fall',
  });
  assert.equal(after.currentSemesterArchived, true);
  assert.equal(after.earnedTotal, 26);
  assert.equal(after.projectedTotal, 26);

  // Re-archiving updated grades for same semester updates in place
  const updatedCourses = [...courses, makeCourse({ id: 'c3', credits: 2, grade: 'S' })];
  const snap2 = buildSemesterArchiveSnapshot({
    semesterCode: '2026-fall',
    courses: updatedCourses,
    gpaScale: '4.0',
  });
  const archives2 = upsertSemesterArchive(archives1, snap2);
  assert.equal(archives2.length, 1);
  assert.equal(archives2[0].earnedCredits, 8);
});

test('resolveAutoSemesterRollover snapshots completed semester when JST semester advances without wiping courses', () => {
  const courses = [
    makeCourse({ id: 'c1', credits: 4, grade: 'S' }),
    makeCourse({ id: 'c2', credits: 2, grade: 'B' }),
  ];

  // First boot initializes lastActiveSemester without archiving prematurely
  const init = resolveAutoSemesterRollover({
    lastActiveSemester: undefined,
    currentSemesterCode: '2026-fall',
    activeCourses: courses,
    semesterArchives: [],
    gpaScale: '4.0',
  });
  assert.equal(init.shouldUpdateLastSemester, true);
  assert.equal(init.nextLastSemester, '2026-fall');
  assert.equal(init.nextArchives, null);

  // Same semester -> no-op
  const same = resolveAutoSemesterRollover({
    lastActiveSemester: '2026-fall',
    currentSemesterCode: '2026-fall',
    activeCourses: courses,
    semesterArchives: [],
    gpaScale: '4.0',
  });
  assert.equal(same.shouldUpdateLastSemester, false);
  assert.equal(same.nextArchives, null);

  // Semester transitions to 2027-spring -> automatically archives 2026-fall
  const rolled = resolveAutoSemesterRollover({
    lastActiveSemester: '2026-fall',
    currentSemesterCode: '2027-spring',
    activeCourses: courses,
    semesterArchives: [],
    gpaScale: '4.0',
  });
  assert.equal(rolled.shouldUpdateLastSemester, true);
  assert.equal(rolled.nextLastSemester, '2027-spring');
  assert.equal(rolled.rolledOverLabel, formatSemesterCodeLabel('2026-fall'));
  assert.equal(rolled.nextArchives?.length, 1);
  assert.equal(rolled.nextArchives?.[0].earnedCredits, 6);
  assert.equal(rolled.nextArchives?.[0].termGpa, 3.33);
});
