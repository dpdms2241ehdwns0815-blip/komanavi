import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { getClassHours } from '../../data/classHours.ts';
import {
  collapseConsecutiveTimetableCourses,
  computeVisiblePeriodCount,
  courseSlotsOverlap,
  findCourseCoveringSlot,
  formatCoursePeriodLabel,
  getCourseCoveredPeriods,
  getCourseSpanPeriods,
} from '../timetableSpan.ts';
import { atomicReplaceTimetablePlan } from '../timetableMatcherCore.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '../../..');

test('computeVisiblePeriodCount defaults to 6 periods (1~6限) and expands only for 7限+', () => {
  assert.equal(computeVisiblePeriodCount([]), 6);
  assert.equal(
    computeVisiblePeriodCount([
      { period: 1 },
      { period: 5 },
      { period: 6 },
    ]),
    6
  );
  assert.equal(
    computeVisiblePeriodCount([
      { period: 6, spanPeriods: 2 },
    ]),
    7
  );
  assert.equal(
    computeVisiblePeriodCount([
      { period: 8 },
    ]),
    8
  );
});

test('multi-period spanPeriods helpers detect coverage, overlaps, and format ranges cleanly', () => {
  const lab = { id: 'c-lab', day: 1, period: 3, spanPeriods: 3, name: '化学実験' };
  assert.equal(getCourseSpanPeriods(lab), 3);
  assert.deepEqual(getCourseCoveredPeriods(lab), [3, 4, 5]);
  assert.equal(formatCoursePeriodLabel(lab), '3〜5限');
  assert.equal(formatCoursePeriodLabel({ period: 6 }), '6限');

  const anchorHit = findCourseCoveringSlot([lab], 1, 3);
  assert.equal(anchorHit?.isAnchor, true);
  assert.equal(anchorHit?.course.id, 'c-lab');

  const contHit = findCourseCoveringSlot([lab], 1, 5);
  assert.equal(contHit?.isAnchor, false);
  assert.equal(contHit?.course.id, 'c-lab');
  assert.equal(findCourseCoveringSlot([lab], 1, 6), null);

  assert.equal(courseSlotsOverlap(lab, { day: 1, period: 5 }), true);
  assert.equal(courseSlotsOverlap(lab, { day: 1, period: 6 }), false);
  assert.equal(courseSlotsOverlap(lab, { day: 2, period: 4 }), false);
});

test('collapseConsecutiveTimetableCourses unifies consecutive identical DB rows into one logical course', () => {
  const rawRows = [
    {
      id: 'uuid-1',
      day: 0,
      period: 1,
      name: '基礎物理学実験',
      room: '実験棟101',
      prof: '佐藤',
      credits: 2,
      colorIdx: 1,
      grade: 'A+',
      absences: 0,
      examInfo: 'レポート',
      reviews: [],
    },
    {
      id: 'uuid-2',
      day: 0,
      period: 2,
      name: '基礎物理学実験',
      room: '実験棟101',
      prof: '佐藤',
      credits: 2,
      colorIdx: 1,
      grade: 'A+',
      absences: 0,
      examInfo: 'レポート',
      reviews: [],
    },
    {
      id: 'uuid-3',
      day: 0,
      period: 3,
      name: '英語',
      room: '201',
      prof: 'Smith',
      credits: 1,
      colorIdx: 2,
      grade: 'A',
      absences: 0,
      examInfo: '試験',
      reviews: [],
    },
  ];

  const collapsed = collapseConsecutiveTimetableCourses(rawRows);
  assert.equal(collapsed.length, 2);
  assert.equal(collapsed[0].id, 'uuid-1');
  assert.equal(collapsed[0].spanPeriods, 2);
  assert.deepEqual(collapsed[0].remoteSlotIds, ['uuid-1', 'uuid-2']);
  assert.equal(collapsed[1].name, '英語');
  assert.equal(collapsed[1].spanPeriods, undefined);
});

test('atomicReplaceTimetablePlan supports 6~7限 and prevents overlapping slots on spanned courses', async () => {
  const baseCourse = {
    id: 'c1',
    day: 2,
    period: 5,
    spanPeriods: 2,
    name: '建築設計演習',
    room: '製図室',
    prof: '田中',
    credits: 4,
    colorIdx: 0,
    grade: 'A+',
    absences: 0,
    examInfo: '課題提出',
    reviews: [],
  };
  const okRes = await atomicReplaceTimetablePlan({
    plans: { A: [], B: [], C: [] },
    activePlan: 'A',
    nextCourses: [baseCourse],
  });
  assert.equal(okRes.ok, true);

  const overlapRes = await atomicReplaceTimetablePlan({
    plans: { A: [], B: [], C: [] },
    activePlan: 'A',
    nextCourses: [
      baseCourse,
      { ...baseCourse, id: 'c2', period: 6, spanPeriods: 1, name: '重複講義' },
    ],
  });
  assert.equal(overlapRes.ok, false);
});

test('getClassHours provides 6th period start times for supported 6+ period universities', () => {
  const doshisha = getClassHours('同志社大学');
  const meijiLit = getClassHours('明治大学', '文学部');
  const chuo = getClassHours('中央大学');
  assert.ok((doshisha?.length ?? 0) >= 6 && doshisha?.[5]?.[0] === '18:25');
  assert.ok((meijiLit?.length ?? 0) >= 6 && meijiLit?.[5]?.[0] === '19:00');
  assert.ok((chuo?.length ?? 0) >= 6 && chuo?.[5]?.[0] === '18:50');
});

test('TimetableChapter, CourseSearchSheet, TimetableImportModal, and komanaviService wire 6 periods, instant manual entry, and single-course span integrity', () => {
  const ttParent = fs.readFileSync(path.join(repoRoot, 'src/components/TimetableChapter.tsx'), 'utf8');
  const ttLayout = fs.readFileSync(path.join(repoRoot, 'src/components/timetable/TimetableChapterLayout.tsx'), 'utf8');
  const ttGrid = fs.readFileSync(path.join(repoRoot, 'src/components/timetable/TimetableMainGrid.tsx'), 'utf8');
  const ttOverlays = fs.readFileSync(path.join(repoRoot, 'src/components/timetable/TimetableOverlays.tsx'), 'utf8');
  const ttPeriodDetail = fs.readFileSync(path.join(repoRoot, 'src/components/timetable/TimetablePeriodDetailOverlay.tsx'), 'utf8');
  assert.match(ttLayout, /<TimetableOverlays\b/);
  assert.match(ttLayout, /<TimetableMainGrid\b/);
  const ttChapter = `${ttParent}\n${ttLayout}\n${ttGrid}\n${ttOverlays}\n${ttPeriodDetail}`;
  const searchSheet = [
    'src/components/CourseSearchSheet.tsx',
    'src/components/course/CourseSearchSheetPanel.tsx',
  ]
    .map((file) => fs.readFileSync(path.join(repoRoot, file), 'utf8'))
    .join('\n');
  const importModal = fs.readFileSync(path.join(repoRoot, 'src/components/TimetableImportModal.tsx'), 'utf8');
  const constants = fs.readFileSync(path.join(repoRoot, 'src/data/constants.ts'), 'utf8');

  assert.ok(constants.includes('num: 6'), 'PERIODS must include 6限');
  assert.ok(ttChapter.includes('computeVisiblePeriodCount(courses)'));
  assert.ok(ttChapter.includes('手入力で追加'));
  assert.ok(ttChapter.includes('minmax(50px, 1fr)'));
  assert.ok(searchSheet.includes('manualSpanPeriods') && searchSheet.includes('手入力'));
  assert.ok(importModal.includes('quickSpanPeriods') && importModal.includes('手入力で追加'));
});
