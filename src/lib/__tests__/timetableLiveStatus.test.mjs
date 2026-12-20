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
  getJstClockSnapshot,
  resolveCoursePeriodTimeWindow,
  resolveLiveTimetableStatus,
} = await import('../timetableLiveStatus.ts');

const SAMPLE_HOURS = [
  ['08:30', '10:15'],
  ['10:25', '12:10'],
  ['13:00', '14:45'],
  ['14:55', '16:40'],
  ['16:50', '18:35'],
  ['18:45', '20:30'],
];

const SAMPLE_COURSES = [
  { id: 'c_mon2', day: 0, period: 2, name: '理系のための法学入門', room: '未定', prof: '', credits: 2, colorIdx: 0 },
  { id: 'c_thu2', day: 3, period: 2, name: '日本語VII読解a(留)', room: '201', prof: '', credits: 2, colorIdx: 1 },
  { id: 'c_thu3_cancel', day: 3, period: 3, name: '休講ゼミ', room: '301', prof: '', credits: 2, colorIdx: 2, status: 'cancelled' },
  { id: 'c_thu4_span', day: 3, period: 4, spanPeriods: 2, name: '実験実習', room: 'Lab', prof: '', credits: 4, colorIdx: 3 },
  { id: 'c_sat1', day: 5, period: 1, name: '土曜集中講義', room: '402', prof: '', credits: 2, colorIdx: 4 },
];

test('getJstClockSnapshot converts UTC across midnight accurately into Asia/Tokyo weekday & time', () => {
  // 2026-12-09T23:30:00Z -> 2026-12-10T08:30:00+09:00 (Thursday JST, dayIndex=3)
  const snap = getJstClockSnapshot(Date.parse('2026-12-09T23:30:00Z'));
  assert.equal(snap.dayIndex, 3);
  assert.equal(snap.dayChar, '木');
  assert.equal(snap.hour, 8);
  assert.equal(snap.minute, 30);
  assert.equal(snap.minuteOfDay, 8 * 60 + 30);
});

test('resolveLiveTimetableStatus identifies in-progress class and remaining minutes in JST', () => {
  // Thursday 10:40 JST -> Thu 2nd period (10:25~12:10) is active with 90m remaining
  const status = resolveLiveTimetableStatus({
    courses: SAMPLE_COURSES,
    classHours: SAMPLE_HOURS,
    nowMs: Date.parse('2026-12-10T10:40:00+09:00'),
  });
  assert.equal(status.mode, 'in_progress');
  assert.equal(status.course?.id, 'c_thu2');
  assert.equal(status.badgeText, '授業中');
  assert.equal(status.countdownText, '残り90分');
  assert.equal(status.activePeriodNum, 2);
});

test('resolveLiveTimetableStatus spans multi-period end times and skips cancelled courses', () => {
  // Thursday 12:30 JST: Thu 3rd (cancelled) skipped -> next is Thu 4-5 span at 14:55 (145m away)
  const beforeSpan = resolveLiveTimetableStatus({
    courses: SAMPLE_COURSES,
    classHours: SAMPLE_HOURS,
    nowMs: Date.parse('2026-12-10T12:30:00+09:00'),
  });
  assert.equal(beforeSpan.mode, 'upcoming_today');
  assert.equal(beforeSpan.course?.id, 'c_thu4_span');
  assert.equal(beforeSpan.countdownText, 'あと145分');

  // Thursday 17:15 JST is inside period 5 of the 4~5 span (14:55~18:35 -> 80m remaining)
  const duringSpan = resolveLiveTimetableStatus({
    courses: SAMPLE_COURSES,
    classHours: SAMPLE_HOURS,
    nowMs: Date.parse('2026-12-10T17:15:00+09:00'),
  });
  assert.equal(duringSpan.mode, 'in_progress');
  assert.equal(duringSpan.course?.id, 'c_thu4_span');
  assert.equal(duringSpan.countdownText, '残り80分');
  assert.equal(duringSpan.window?.startLabel, '14:55');
  assert.equal(duringSpan.window?.endLabel, '18:35');
});

test('resolveLiveTimetableStatus wraps across Friday, Saturday, and Sunday to the next chronological course', () => {
  // Friday 20:00 JST -> tomorrow (Saturday) has c_sat1
  const friNight = resolveLiveTimetableStatus({
    courses: SAMPLE_COURSES,
    classHours: SAMPLE_HOURS,
    nowMs: Date.parse('2026-12-11T20:00:00+09:00'),
  });
  assert.equal(friNight.mode, 'upcoming_week');
  assert.equal(friNight.course?.id, 'c_sat1');
  assert.equal(friNight.countdownText, '明日');

  // Sunday 11:00 JST -> tomorrow (Monday) has c_mon2
  const sunMorning = resolveLiveTimetableStatus({
    courses: SAMPLE_COURSES,
    classHours: SAMPLE_HOURS,
    nowMs: Date.parse('2026-12-13T11:00:00+09:00'),
  });
  assert.equal(sunMorning.mode, 'upcoming_week');
  assert.equal(sunMorning.course?.id, 'c_mon2');
  assert.equal(sunMorning.countdownText, '明日');
});

test('resolveCoursePeriodTimeWindow falls back gracefully when period exceeds classHours length', () => {
  const win = resolveCoursePeriodTimeWindow(7, 1, SAMPLE_HOURS);
  assert.ok(win);
  assert.equal(win.startLabel, '19:40');
  assert.equal(win.endMin - win.startMin, 90);
});

test('TimetableChapter, komanaviService, and sync hooks wire live clocks, timetable Realtime, and foreground catchup', () => {
  const ttSrc = fs.readFileSync(path.join(repoRoot, 'src/components/TimetableChapter.tsx'), 'utf8');
  const ttLayout = fs.readFileSync(path.join(repoRoot, 'src/components/timetable/TimetableChapterLayout.tsx'), 'utf8');
  const gridSrc = fs.readFileSync(path.join(repoRoot, 'src/components/timetable/TimetableMainGrid.tsx'), 'utf8');
  assert.ok(ttSrc.includes('useChatClockTick'));
  assert.ok(ttSrc.includes('resolveLiveTimetableStatus'));
  assert.ok(ttLayout.includes('<TimetableMainGrid') && ttSrc.includes('tasks: routineStore.tasks') && ttLayout.includes('tasks={tasks}') && ttLayout.includes('now={liveNowDate}'));
  assert.ok(gridSrc.includes('liveTimetableStatus.activePeriodNum'));
  assert.ok(gridSrc.includes('countUpcomingTasksWithin7Days(tasks, routineKey, now)'));

  const svcSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/komanaviService.ts'), 'utf8');
  const timetableServiceSrc = fs.readFileSync(path.join(repoRoot, 'src/lib/komanavi/timetableCourseService.ts'), 'utf8');
  assert.ok(svcSrc.includes("export * from '@/lib/komanavi/timetableCourseService'"));
  assert.ok(timetableServiceSrc.includes(".from('timetable_plans')"));
  assert.ok(timetableServiceSrc.includes(".from('timetable_items')"));

  const sessionSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useSupabaseSessionSync.ts'), 'utf8');
  assert.ok(sessionSrc.includes('visibilitychange'));
  assert.ok(sessionSrc.includes('subscribeRemoteUpdates(uni, triggerDebouncedSync, sessionUserId)'));

  const socialSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useUniversityLiveSocial.ts'), 'utf8');
  assert.ok(socialSrc.includes('visibilitychange'));
});
