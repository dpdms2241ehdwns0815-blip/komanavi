import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { withRequestTimeout } from '../requestTimeout.ts';

test('timeout aborts the actual request and preserves caller cancellation', async () => {
  const parent = new AbortController();
  const waitForAbort = (signal) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
  });
  await assert.rejects(withRequestTimeout(5, waitForAbort), { name: 'TimeoutError' });
  const pending = withRequestTimeout(500, waitForAbort, parent.signal);
  parent.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(await withRequestTimeout(20, async () => 'ok'), 'ok');
});

test('OCR always routes through the built-in server Edge Function and requires explicit sample mode', async () => {
  const fakeSupabase = 'data:text/javascript,export const isSupabaseConfigured=true; export let calls=0; export const supabase={functions:{async invoke(){calls++;return {data:{ok:false,error:"Quota exhausted"},error:null};}}};';
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === '@/data/constants') return nextResolve(new URL('../../data/constants.ts', import.meta.url).href, context);
      if (specifier === '@/data/universities') return nextResolve(new URL('../../data/universities.ts', import.meta.url).href, context);
      if (specifier === '@/lib/supabase') return nextResolve(fakeSupabase, context);
      if (specifier === '@/lib/requestTimeout') return nextResolve(new URL('../requestTimeout.ts', import.meta.url).href, context);
      if (specifier === './guestSession' || specifier === '@/lib/guestSession') {
        return nextResolve(new URL('../guestSession.ts', import.meta.url).href, context);
      }
      if (specifier === './localJsonCache' || specifier === '@/lib/localJsonCache') {
        return nextResolve(new URL('../localJsonCache.ts', import.meta.url).href, context);
      }
      return nextResolve(specifier, context);
    },
  });
  try {
    const { extractTimetableFromDataUrl } = await import('../timetableParser.ts');
    const state = await import(fakeSupabase);
    const image = 'data:image/png;base64,AAAA';
    const practice = await extractTimetableFromDataUrl(image, undefined, { sample: true });
    assert.equal(practice.source, 'sample-vision');
    assert.equal(state.calls, 0);
    // Even if a personal key argument is supplied, OCR ignores BYOK and routes through built-in Edge Function
    const serverWithKey = await extractTimetableFromDataUrl(image, { provider: 'gemini', apiKey: 'fixture' });
    assert.equal(serverWithKey.error, 'Quota exhausted');
    assert.equal(state.calls, 1);
    const server = await extractTimetableFromDataUrl(image);
    assert.equal(server.error, 'Quota exhausted');
    assert.equal(state.calls, 2);
  } finally {
    hooks.deregister();
  }
});

test('OCR submission RLS migration enforces master-only status review', () => {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
  const adminSrc = fs.readFileSync(path.join(repoRoot, 'src/app/admin/page.tsx'), 'utf8');
  const migrationSql = fs.readFileSync(
    path.join(repoRoot, 'supabase/migrations/20261206030000_stage_timetable_ocr_submissions.sql'),
    'utf8'
  );

  assert.equal(adminSrc.includes("'ocr_review'"), false, 'Removed obsolete OCR review tab from /admin');

  assert.ok(migrationSql.includes('ENABLE ROW LEVEL SECURITY'));
  assert.ok(migrationSql.includes('GRANT SELECT, UPDATE (status) ON public.timetable_ocr_submissions TO authenticated'));
  assert.ok(migrationSql.includes('timetable_ocr_submissions_master_read'));
  assert.ok(migrationSql.includes('timetable_ocr_submissions_master_update'));
});

test('OCR catalog matching searches all campuses and prefers the primary campus while keeping shared courses', async () => {
  const {
    canonicalizeCampusName,
    filterCatalogByCampus,
    isCourseMatchingCampus,
    matchExtractedSlotsToCatalog,
  } = await import('../timetableMatcherCore.ts');

  assert.equal(canonicalizeCampusName('衣笠キャンパス'), '衣笠');
  assert.equal(canonicalizeCampusName('びわこ・くさつキャンパス'), 'bkc');
  assert.equal(canonicalizeCampusName('大阪いばらきキャンパス'), 'oic');
  assert.equal(isCourseMatchingCampus({ campus: 'びわこ・くさつ', campusName: 'びわこ・くさつキャンパス' }, 'BKC'), true);
  assert.equal(isCourseMatchingCampus({ campus: '西早稲田', campusName: '西早稲田' }, '早稲田'), false);
  assert.equal(isCourseMatchingCampus({ campus: '*', campusName: '*' }, '衣笠'), true);
  assert.equal(isCourseMatchingCampus({ campus: '', campusName: undefined }, '衣笠'), true);

  const catalog = [
    {
      courseCode: 'LAW101',
      universityName: '立命館大学',
      day: 1,
      period: 2,
      campus: '衣笠',
      campusName: '衣笠キャンパス',
      title: '法学入門',
      room: '以学館101',
      professor: '佐藤 健一',
      credits: 2,
      category: '専門必修',
      evalBreakdown: '試験100%',
      examInfo: '筆記',
      tags: [],
      summary: { jp: '', en: '' },
      sampleReview: '',
      overallRating: 4.2,
      easinessRating: 4.0,
      fulfillmentRating: 4.1,
      workloadRating: 4.0,
      attendancePolicy: '',
      aiStudyTips: [],
      lastAiSyncedAt: '',
      copyrightSafeNotice: '',
      userReviews: [],
    },
    {
      courseCode: 'ECO101',
      universityName: '立命館大学',
      day: 1,
      period: 2,
      campus: 'びわこ・くさつ',
      campusName: 'びわこ・くさつキャンパス',
      title: '法学入門',
      room: 'アクロス302',
      professor: '鈴木 一郎',
      credits: 2,
      category: '専門選択',
      evalBreakdown: '試験100%',
      examInfo: '筆記',
      tags: [],
      summary: { jp: '', en: '' },
      sampleReview: '',
      overallRating: 4.0,
      easinessRating: 4.0,
      fulfillmentRating: 4.0,
      workloadRating: 4.0,
      attendancePolicy: '',
      aiStudyTips: [],
      lastAiSyncedAt: '',
      copyrightSafeNotice: '',
      userReviews: [],
    },
    {
      courseCode: 'BUS101',
      universityName: '立命館大学',
      day: 2,
      period: 4,
      campus: '大阪いばらき',
      campusName: '大阪いばらきキャンパス',
      title: 'マーケティング基礎',
      room: 'A棟101',
      professor: '田中 花子',
      credits: 2,
      category: '専門必修',
      evalBreakdown: 'レポート',
      examInfo: 'レポート',
      tags: [],
      summary: { jp: '', en: '' },
      sampleReview: '',
      overallRating: 4.5,
      easinessRating: 4.4,
      fulfillmentRating: 4.3,
      workloadRating: 4.2,
      attendancePolicy: '',
      aiStudyTips: [],
      lastAiSyncedAt: '',
      copyrightSafeNotice: '',
      userReviews: [],
    },
    {
      courseCode: 'ALL101',
      universityName: '立命館大学',
      day: 3,
      period: 1,
      campus: '*',
      campusName: '*',
      title: 'データサイエンス基礎',
      room: 'オンライン',
      professor: '佐々木 美咲',
      credits: 2,
      category: '教養',
      evalBreakdown: '小テスト',
      examInfo: 'なし',
      tags: [],
      summary: { jp: '', en: '' },
      sampleReview: '',
      overallRating: 4.1,
      easinessRating: 4.2,
      fulfillmentRating: 4.0,
      workloadRating: 4.3,
      attendancePolicy: '',
      aiStudyTips: [],
      lastAiSyncedAt: '',
      copyrightSafeNotice: '',
      userReviews: [],
    },
  ];

  const kinugasaOnly = filterCatalogByCampus(catalog, '衣笠');
  assert.deepEqual(
    kinugasaOnly.map((c) => c.courseCode),
    ['LAW101', 'ALL101']
  );

  const matched = matchExtractedSlotsToCatalog(
    [
      { day: 1, period: 2, rawTitle: '法学入門', rawProfessor: '', rawRoom: '' },
      { day: 3, period: 1, rawTitle: 'データサイエンス基礎', rawProfessor: '', rawRoom: '' },
      { day: 2, period: 4, rawTitle: 'マーケティング基礎', rawProfessor: '', rawRoom: '' },
    ],
    catalog,
    undefined,
    { preferredCampus: '衣笠' }
  );

  // BKC remains visible, but the primary-campus LAW101 candidate ranks first and is auto-matched.
  assert.equal(matched[0].status, 'matched');
  assert.equal(matched[0].selectedCandidate?.courseCode, 'LAW101');
  assert.equal(matched[0].candidates.length, 2);
  assert.equal(matched[0].candidates[1].course.courseCode, 'ECO101');

  // Wildcard '*' all-campus course still matches cleanly
  assert.equal(matched[1].status, 'matched');
  assert.equal(matched[1].selectedCandidate?.courseCode, 'ALL101');

  // An OIC-only course remains available when it is the only syllabus match.
  assert.equal(matched[2].selectedCandidate?.courseCode, 'BUS101');
  assert.equal(matched[2].candidates[0].course.campus, '大阪いばらき');
});
