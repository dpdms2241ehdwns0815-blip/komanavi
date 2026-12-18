import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { getClassHours } from '../../data/classHours.ts';
import {
  buildCalendarSyncEvents,
  DEDICATED_TIMETABLE_CALENDAR_NAME,
  mergeConsecutiveCalendarCourses,
  syncTimetableToDeviceCalendarWithDeps,
  weekdayIndexToByDay,
} from '../calendarSyncCore.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '../../..');

test('weekdayIndexToByDay maps Mon-Sat (0..5) cleanly and rejects out-of-range days', () => {
  assert.equal(weekdayIndexToByDay(0), 'MO');
  assert.equal(weekdayIndexToByDay(1), 'TU');
  assert.equal(weekdayIndexToByDay(2), 'WE');
  assert.equal(weekdayIndexToByDay(3), 'TH');
  assert.equal(weekdayIndexToByDay(4), 'FR');
  assert.equal(weekdayIndexToByDay(5), 'SA');
  assert.equal(weekdayIndexToByDay(-1), null);
  assert.equal(weekdayIndexToByDay(6), null);
});

test('buildCalendarSyncEvents applies university-specific classHours and JST timestamps', () => {
  const refDate = new Date('2026-12-10T00:00:00.000Z'); // Thu 09:00 JST in week of Mon 2026-12-07
  const doshishaHours = getClassHours('同志社大学');
  const events = buildCalendarSyncEvents({
    uni: '同志社大学',
    semester: '2026秋学期',
    planName: 'A',
    classHours: doshishaHours,
    referenceDate: refDate,
    courses: [
      {
        id: 'c1',
        day: 0,
        period: 2,
        name: '憲法入門',
        room: '良心館RY101',
        prof: '山田太郎',
        credits: 2,
      },
      {
        id: 'c2',
        day: 5,
        period: 1,
        name: '土曜ゼミナール',
        room: '明徳館M201',
        prof: '鈴木花子',
        credits: 2,
      },
    ],
  });

  assert.equal(events.length, 2);

  // Monday 2nd period at Doshisha: 10:45 - 12:15 JST on 2026-12-07
  assert.equal(events[0].byDay, 'MO');
  assert.equal(events[0].startTime, '10:45');
  assert.equal(events[0].endTime, '12:15');
  assert.equal(events[0].rrule, 'FREQ=WEEKLY;BYDAY=MO;COUNT=15');
  assert.equal(events[0].timezone, 'Asia/Tokyo');
  assert.equal(new Date(events[0].startMs).toISOString(), '2026-12-07T01:45:00.000Z');
  assert.equal(new Date(events[0].endMs).toISOString(), '2026-12-07T03:15:00.000Z');
  assert.equal(events[0].location, '良心館RY101');
  assert.ok(events[0].description.includes('山田太郎'));
  assert.ok(events[0].description.includes('2単位'));

  // Saturday 1st period at Doshisha: 09:00 - 10:30 JST on 2026-12-12
  assert.equal(events[1].byDay, 'SA');
  assert.equal(events[1].rrule, 'FREQ=WEEKLY;BYDAY=SA;COUNT=15');
  assert.equal(new Date(events[1].startMs).toISOString(), '2026-12-12T00:00:00.000Z');
});

test('mergeConsecutiveCalendarCourses & buildCalendarSyncEvents merge spanPeriods and adjacent identical courses', () => {
  const ritsumeikanHours = getClassHours('立命館大学', '法学部');
  const courses = [
    {
      id: 'span-1',
      day: 1,
      period: 1,
      spanPeriods: 2,
      name: '基礎演習',
      room: '以学館101',
      prof: '佐藤',
      credits: 2,
    },
    {
      id: 'adj-1',
      day: 3,
      period: 3,
      name: '物理学実験',
      room: '実験棟A',
      prof: '高橋',
      credits: 2,
    },
    {
      id: 'adj-2',
      day: 3,
      period: 4,
      name: '物理学実験',
      room: '実験棟A',
      prof: '高橋',
      credits: 2,
    },
    {
      id: 'diff-1',
      day: 3,
      period: 5,
      name: '英語リーディング',
      room: '敬学館202',
      prof: 'Tanaka',
      credits: 1,
    },
  ];

  const merged = mergeConsecutiveCalendarCourses(courses);
  assert.equal(merged.length, 3);
  assert.equal(merged[0].startPeriod, 1);
  assert.equal(merged[0].endPeriod, 2);
  assert.equal(merged[1].startPeriod, 3);
  assert.equal(merged[1].endPeriod, 4);

  const events = buildCalendarSyncEvents({
    uni: '立命館大学',
    faculty: '法学部',
    planName: 'A',
    classHours: ritsumeikanHours,
    courses,
    referenceDate: new Date('2026-12-10T00:00:00.000Z'),
  });
  assert.equal(events.length, 3);
  assert.equal(events[0].startTime, '09:00');
  assert.equal(events[0].endTime, '12:20');
  assert.equal(events[1].startTime, '13:10');
  assert.equal(events[1].endTime, '16:30');
  assert.equal(events[2].startTime, '16:40');
  assert.equal(events[2].endTime, '18:15');
});

test('syncTimetableToDeviceCalendarWithDeps defends against empty timetables without writing events or exporting .ics', async () => {
  let nativeCalled = false;
  let webIcsCalled = false;

  const emptyNativeRes = await syncTimetableToDeviceCalendarWithDeps(
    {
      uni: '早稲田大学',
      planName: 'A',
      courses: [],
    },
    {
      isNativePlatform: () => true,
      getPlatform: () => 'android',
      resolveClassHours: getClassHours,
      syncNative: async () => {
        nativeCalled = true;
        return { syncedCount: 0 };
      },
      exportWebIcs: () => {
        webIcsCalled = true;
      },
    }
  );

  assert.equal(emptyNativeRes.ok, false);
  assert.equal(emptyNativeRes.reason, 'empty');
  assert.equal(emptyNativeRes.syncedCount, 0);
  assert.equal(emptyNativeRes.message, '同期する授業がありません');
  assert.equal(nativeCalled, false);
  assert.equal(webIcsCalled, false);
});

test('syncTimetableToDeviceCalendarWithDeps calls native bridge on Capacitor and falls back to .ics on Web', async () => {
  const sampleCourses = [
    {
      id: 'w1',
      day: 2,
      period: 1,
      name: 'ミクロ経済学',
      room: '11号館501',
      prof: '伊藤',
      credits: 2,
    },
  ];

  let syncedPayload = null;
  const nativeRes = await syncTimetableToDeviceCalendarWithDeps(
    {
      uni: '早稲田大学',
      faculty: '商学部',
      semester: '2026秋学期',
      planName: 'B',
      courses: sampleCourses,
    },
    {
      isNativePlatform: () => true,
      getPlatform: () => 'ios',
      resolveClassHours: getClassHours,
      syncNative: async (payload) => {
        syncedPayload = payload;
        return { syncedCount: payload.events.length, calendarName: payload.calendarName };
      },
      exportWebIcs: () => {
        throw new Error('Should not export .ics on native');
      },
    }
  );

  assert.equal(nativeRes.ok, true);
  assert.equal(nativeRes.platform, 'ios');
  assert.equal(nativeRes.syncedCount, 1);
  assert.equal(nativeRes.message, '1件の授業をカレンダーに自動同期しました');
  assert.equal(syncedPayload?.calendarName, DEDICATED_TIMETABLE_CALENDAR_NAME);
  assert.equal(syncedPayload?.events[0].startTime, '08:50');
  assert.equal(syncedPayload?.events[0].endTime, '10:30');

  let webIcsCount = 0;
  const webRes = await syncTimetableToDeviceCalendarWithDeps(
    {
      uni: '早稲田大学',
      faculty: '商学部',
      planName: 'B',
      courses: sampleCourses,
    },
    {
      isNativePlatform: () => false,
      getPlatform: () => 'web',
      resolveClassHours: getClassHours,
      syncNative: async () => {
        throw new Error('Should not call native plugin on web');
      },
      exportWebIcs: (_uni, coursesArg) => {
        webIcsCount = coursesArg.length;
      },
    }
  );
  assert.equal(webRes.ok, true);
  assert.equal(webRes.platform, 'web');
  assert.equal(webRes.fallbackIcs, true);
  assert.equal(webIcsCount, 1);

  const deniedRes = await syncTimetableToDeviceCalendarWithDeps(
    {
      uni: '早稲田大学',
      planName: 'A',
      courses: sampleCourses,
    },
    {
      isNativePlatform: () => true,
      getPlatform: () => 'android',
      resolveClassHours: getClassHours,
      syncNative: async () => {
        const err = new Error('Calendar permission denied');
        err.code = 'PERMISSION_DENIED';
        throw err;
      },
      exportWebIcs: () => {},
    }
  );
  assert.equal(deniedRes.ok, false);
  assert.equal(deniedRes.reason, 'permission_denied');
});

test('Android, iOS, and TimetableChapter UI calendar sync contracts are wired cleanly', () => {
  const androidPlugin = fs.readFileSync(
    path.join(repoRoot, 'android/app/src/main/java/jp/komanavi/app/CalendarSyncPlugin.java'),
    'utf8'
  );
  const manifest = fs.readFileSync(path.join(repoRoot, 'android/app/src/main/AndroidManifest.xml'), 'utf8');
  const mainActivity = fs.readFileSync(
    path.join(repoRoot, 'android/app/src/main/java/jp/komanavi/app/MainActivity.java'),
    'utf8'
  );
  const iosPlugin = fs.readFileSync(path.join(repoRoot, 'ios/App/App/CalendarSyncPlugin.swift'), 'utf8');
  const appDelegate = fs.readFileSync(path.join(repoRoot, 'ios/App/App/AppDelegate.swift'), 'utf8');
  const infoPlist = fs.readFileSync(path.join(repoRoot, 'ios/App/App/Info.plist'), 'utf8');
  const plistTemplate = fs.readFileSync(path.join(repoRoot, 'docs/IOS_INFO_PLIST_TEMPLATE.xml'), 'utf8');
  const timetableChapterPath = path.join(repoRoot, 'src/components/TimetableChapter.tsx');
  const timetableChapter = fs.readFileSync(timetableChapterPath, 'utf8');
  const timetableOverlays = fs.readFileSync(path.join(repoRoot, 'src/components/timetable/TimetableOverlays.tsx'), 'utf8');
  assert.match(timetableChapter, /<TimetableOverlays\b/);
  assert.ok(timetableChapter.includes('TimetableOverlays'));
  const timetableUi = `${timetableChapter}\n${timetableOverlays}`;

  assert.ok(androidPlugin.includes('name = "CalendarSync"'));
  assert.ok(androidPlugin.includes('CalendarContract.Events.DURATION'));
  assert.ok(androidPlugin.includes('KomaNavi 時間割'));
  assert.ok(manifest.includes('android.permission.READ_CALENDAR'));
  assert.ok(manifest.includes('android.permission.WRITE_CALENDAR'));
  assert.ok(mainActivity.includes('this.initialPlugins.add(CalendarSyncPlugin.class);'));

  assert.ok(iosPlugin.includes('requestFullAccessToEvents'));
  assert.ok(iosPlugin.includes('EKRecurrenceRule'));
  assert.ok(appDelegate.includes('registerPluginInstance(CalendarSyncPlugin())'));
  assert.ok(infoPlist.includes('NSCalendarsFullAccessUsageDescription'));
  assert.ok(plistTemplate.includes('NSCalendarsFullAccessUsageDescription'));

  assert.ok(timetableUi.includes('カレンダーに自動連携'));
  assert.ok(timetableUi.includes('Apple / Google カレンダーへ時間割を自動登録・更新'));
  assert.ok(timetableUi.includes('syncTimetableToDeviceCalendar'));
  assert.ok(timetableUi.includes('calendarSyncPopupResult') && timetableUi.includes('カレンダーに連携しました'));
});
