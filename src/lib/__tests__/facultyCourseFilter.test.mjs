import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import {
  buildCourseSearchIndex,
  formatFacultyBadgeLabel,
  isStudentFacultyFilterable,
  matchesStudentFaculty,
  queryCourseSearchIndex,
  resolveCourseFacultyName,
  splitFacultyTokens,
} from '../catalog/courseSearchEngine.ts';

const ROOT = path.resolve(import.meta.dirname, '..', '..', '..');

test('faculty filter: Law student sees Law + common/liberal-arts courses and excludes unrelated faculties', () => {
  assert.equal(isStudentFacultyFilterable('法学部'), true);
  assert.equal(isStudentFacultyFilterable(''), false);
  assert.equal(isStudentFacultyFilterable('学部未設定'), false);
  assert.equal(isStudentFacultyFilterable('全学部'), false);

  // Eligible for 法学部
  assert.equal(matchesStudentFaculty('法学部', '専門必修', '法学部'), true);
  assert.equal(matchesStudentFaculty('法学部（衣笠）', '専門選択', '法学部'), true);
  assert.equal(matchesStudentFaculty('法学科', '専門選択', '法学部'), true);
  assert.equal(matchesStudentFaculty('全学共通', '教養', '法学部'), true);
  assert.equal(matchesStudentFaculty('共通教育科目', '教養', '法学部'), true);
  assert.equal(matchesStudentFaculty('外国語教育センター', '外国語', '法学部'), true);
  assert.equal(matchesStudentFaculty('教職課程', '自由', '法学部'), true);
  assert.equal(matchesStudentFaculty('', '専門選択', '法学部'), true);

  // Excluded for 法学部
  assert.equal(matchesStudentFaculty('理工学部', '専門選択', '法学部'), false);
  assert.equal(matchesStudentFaculty('情報理工学部', '専門選択', '法学部'), false);
  assert.equal(matchesStudentFaculty('薬学部', '専門必修', '法学部'), false);
  assert.equal(matchesStudentFaculty('経済学部', '専門選択', '法学部'), false);
  assert.equal(matchesStudentFaculty('経営学部', '専門選択', '法学部'), false);
  assert.equal(matchesStudentFaculty('食マネジメント学部', '専門必修', '法学部'), false);
  assert.equal(matchesStudentFaculty('国際関係学部', '外国語', '法学部'), false);
  // Named faculties containing words like スポーツ / 教養 / 外国語 / キャリア must NOT be treated as universal open courses
  assert.equal(matchesStudentFaculty('スポーツ健康科学部', '専門必修', '法学部'), false);
  assert.equal(matchesStudentFaculty('国際教養学部', '専門必修', '法学部'), false);
  assert.equal(matchesStudentFaculty('外国語学部', '外国語', '法学部'), false);
  assert.equal(matchesStudentFaculty('キャリアデザイン学部', '専門選択', '法学部'), false);
  assert.equal(matchesStudentFaculty('スポーツ健康科学部', '専門必修', 'スポーツ健康科学部'), true);
  assert.equal(matchesStudentFaculty('デザイン・アート学部', '専門必修', 'デザイン・アート学部'), true);
  assert.equal(matchesStudentFaculty('デザイン・アート学部', '専門必修', '法学部'), false);

  // Guard single-kanji stem collision: 理学部 must NOT match 情報理工学部 or 心理学部
  assert.equal(matchesStudentFaculty('情報理工学部', '専門選択', '理学部'), false);
  assert.equal(matchesStudentFaculty('心理学部', '専門選択', '理学部'), false);
  assert.equal(matchesStudentFaculty('理学部', '専門必修', '理学部'), true);
  assert.equal(matchesStudentFaculty('理工学部', '専門必修', '情報理工学部'), false);
  assert.equal(matchesStudentFaculty('情報理工学部', '専門必修', '情報理工学部'), true);
});

test('resolveCourseFacultyName infers faculty from curated JSON records without explicit facultyName', () => {
  assert.equal(
    resolveCourseFacultyName({
      courseCode: 'RITS-013',
      title: '食マネジメント学部基礎演習',
      professor: '食マネジメント学部 担当教員',
      category: '専門必修',
      summary: {
        jp: '立命館大学 食マネジメント学部の開講科目「食マネジメント学部基礎演習」。',
      },
    }),
    '食マネジメント学部'
  );
  assert.equal(
    resolveCourseFacultyName({
      courseCode: 'RITS-005',
      title: '国際関係論',
      professor: '国際関係学部 担当教員',
      category: '専門必修',
      summary: {
        jp: '立命館大学 国際関係学部の開講科目「国際関係論」。',
      },
    }),
    '国際関係学部'
  );
  assert.equal(
    resolveCourseFacultyName({
      courseCode: 'RITS-009',
      title: 'デザイン・アート学部基礎演習',
      professor: 'デザイン・アート学部 担当教員',
      category: '専門必修',
      summary: {
        jp: '立命館大学 デザイン・アート学部の開講科目「デザイン・アート学部基礎演習」。',
      },
    }),
    'デザイン・アート学部'
  );
  assert.equal(
    resolveCourseFacultyName({
      courseCode: 'ISCT-001',
      title: '物理学概論',
      professor: '理学院 担当教員',
      category: '専門必修',
      summary: { jp: '東京科学大学 理学院の開講科目「物理学概論」。' },
    }),
    '理学院'
  );
  assert.equal(
    resolveCourseFacultyName({
      courseCode: 'TUS-001',
      title: '物理学概論',
      professor: '理学部第一部 担当教員',
      category: '専門必修',
      summary: { jp: '東京理科大学 理学部第一部の開講科目「物理学概論」。' },
    }),
    '理学部第一部'
  );

  // End-to-end check on actual public/data/universities/ritsumeikan.json.gz
  const ritsGzPath = path.join(ROOT, 'public', 'data', 'universities', 'ritsumeikan.json.gz');
  const ritsJson = JSON.parse(zlib.gunzipSync(fs.readFileSync(ritsGzPath)).toString('utf8'));
  const lawEligibleCodes = ritsJson.courses
    .filter((c) => matchesStudentFaculty(resolveCourseFacultyName(c), c.category, '法学部'))
    .map((c) => c.courseCode)
    .sort();
  assert.deepEqual(lawEligibleCodes, ['RITS-001', 'RITS-002', 'RITS-GEN14', 'RITS-GEN15']);
});

test('multi-faculty badge formatting ("〜学部 ほかN学部") & grad-only isolation across real R2 formats', () => {
  const rits16 =
    '法学部,経済学部,経営学部,産業社会学部,国際関係学部,政策科学部,文学部,デザイン・アート学部,映像学部,総合心理学部,理工学部,食マネジメント学部,情報理工学部,生命科学部,薬学部,スポーツ健康科学部';
  assert.equal(splitFacultyTokens(rits16).length, 16);
  assert.ok(splitFacultyTokens(rits16).includes('デザイン・アート学部'));
  assert.equal(formatFacultyBadgeLabel(rits16, '法学部'), '法学部 ほか15学部');
  assert.equal(formatFacultyBadgeLabel(rits16, '情報理工学部'), '情報理工学部 ほか15学部');
  assert.equal(matchesStudentFaculty(rits16, '専門選択', '法学部'), true);

  // Graduate-only multi-faculty course must NOT match undergraduate 法学部
  const ritsGrad21 =
    '法学研究科,経済学研究科,経営学研究科,社会学研究科,国際関係研究科,政策科学研究科,文学研究科,理工学研究科,先端総合学術研究科,言語教育情報研究科,法務研究科,テクノロジー・マネジメント研究科,経営管理研究科,スポーツ健康科学研究科,映像研究科,情報理工学研究科,生命科学研究科,薬学研究科,教職研究科,人間科学研究科,食マネジメント研究科';
  assert.equal(matchesStudentFaculty(ritsGrad21, '専門選択', '法学部'), false);
  assert.equal(matchesStudentFaculty(ritsGrad21, '専門選択', '法学研究科'), true);
  assert.equal(formatFacultyBadgeLabel(ritsGrad21, '法学研究科'), '法学研究科 ほか20研究科');

  // Doshisha dual undergrad + grad format
  assert.deepEqual(splitFacultyTokens('法学部・法学研究科'), ['法学部', '法学研究科']);
  assert.equal(matchesStudentFaculty('法学部・法学研究科', '専門選択', '法学部'), true);
  assert.equal(matchesStudentFaculty('スポーツ健康科学部・スポーツ健康科学研究科', '専門選択', '法学部'), false);
  assert.equal(formatFacultyBadgeLabel('法学部・法学研究科', '法学部'), '法学部 ほか1研究科');

  // Kwansei Gakuin code + English duplicate, Chiba prefix, Okayama universal common, Aogaku dirty prose
  assert.equal(formatFacultyBadgeLabel('21 神学部／School of Theology', '法学部'), '神学部');
  assert.equal(matchesStudentFaculty('21 神学部／School of Theology', '専門選択', '法学部'), false);
  assert.equal(formatFacultyBadgeLabel('学部／法政経学部', '法政経学部'), '法政経学部');
  assert.equal(formatFacultyBadgeLabel('(91)全学共通科目/英語科目/教養教育科目', '法学部'), '全学共通科目');
  assert.equal(formatFacultyBadgeLabel('小薗先生の本科目は前期、後期開講しているが講義内容は同じ', '法学部'), '');
  assert.equal(matchesStudentFaculty('小薗先生の本科目は前期、後期開講しているが講義内容は同じ', '専門選択', '法学部'), true);
});

test('courseSearchEngine: queryCourseSearchIndex enforces facultyFilter accurately', () => {
  const index = buildCourseSearchIndex('ritsumei', [
    {
      courseCode: 'LAW1010',
      title: '民法総則Ⅰ',
      professor: '佐藤 健一',
      room: '以学館2号',
      campus: '衣笠',
      faculty: '法学部',
      day: 0,
      period: 2,
      credits: 2,
      category: '専門必修',
      evalBreakdown: '期末筆記 70%',
      examInfo: '筆記',
      tags: ['#六法持込可'],
      overallRating: 4.5,
      easinessRating: 4.0,
      fulfillmentRating: 4.7,
      reviewCount: 10,
    },
    {
      courseCode: 'GEN1102',
      title: '現代社会とメディア論',
      professor: '高橋 健',
      room: '存心館101',
      campus: '衣笠',
      faculty: '全学共通',
      day: 1,
      period: 2,
      credits: 2,
      category: '教養',
      evalBreakdown: 'レポート 100%',
      examInfo: 'テストなし',
      tags: ['#テストなし'],
      overallRating: 4.8,
      easinessRating: 4.9,
      fulfillmentRating: 4.5,
      reviewCount: 12,
    },
    {
      courseCode: 'INF1050',
      title: 'データ構造とアルゴリズム',
      professor: '中村 拓也',
      room: 'クリエーションコア202',
      campus: 'BKC',
      faculty: '情報理工学部',
      day: 2,
      period: 3,
      credits: 2,
      category: '専門選択',
      evalBreakdown: '演習 100%',
      examInfo: '課題',
      tags: ['#プログラミング'],
      overallRating: 4.4,
      easinessRating: 3.5,
      fulfillmentRating: 4.6,
      reviewCount: 8,
    },
  ]);

  const lawOnly = queryCourseSearchIndex(index, { facultyFilter: '法学部' });
  assert.deepEqual(
    lawOnly.hits.map((h) => h.courseCode).sort(),
    ['GEN1102', 'LAW1010']
  );

  const allFaculties = queryCourseSearchIndex(index, {});
  assert.deepEqual(
    allFaculties.hits.map((h) => h.courseCode).sort(),
    ['GEN1102', 'INF1050', 'LAW1010']
  );
});

test('CourseSearchSheet & page.tsx wire userFaculty with default-ON faculty scope and 1-tap all-faculty toggle', () => {
  const sheetSrc = [
    'CourseSearchSheet.tsx',
    'course/CourseSearchSheetPanel.tsx',
    'course/CourseSearchResultsView.tsx',
  ]
    .map((file) => fs.readFileSync(path.join(ROOT, 'src', 'components', file), 'utf8'))
    .join('\n');
  assert.ok(sheetSrc.includes('userFaculty'), 'CourseSearchSheet must accept userFaculty');
  assert.ok(sheetSrc.includes('matchesStudentFaculty'), 'CourseSearchSheet must filter by matchesStudentFaculty');
  assert.ok(sheetSrc.includes('全学部の講義から探す'), 'Empty state must offer 1-tap fallback to all faculties');

  const pageSrc = fs.readFileSync(path.join(ROOT, 'src', 'app', 'page.tsx'), 'utf8') + fs.readFileSync(path.join(ROOT, 'src', 'components', 'home', 'HomePageContent.tsx'), 'utf8');
  const overlaysSrc = fs.readFileSync(path.join(ROOT, 'src', 'components', 'AppOverlaysHost.tsx'), 'utf8');
  const profileMapActionsSrc =
    fs.readFileSync(path.join(ROOT, 'src', 'hooks', 'useProfileAndMapActions.ts'), 'utf8') +
    fs.readFileSync(path.join(ROOT, 'src', 'hooks', 'useProfileActions.ts'), 'utf8');
  assert.ok(pageSrc.includes('<AppOverlaysHost'), 'page.tsx must render the overlay host');
  assert.ok(overlaysSrc.includes('userFaculty={faculty}'), 'AppOverlaysHost must pass userFaculty={faculty} to CourseSearchSheet');
  assert.ok(overlaysSrc.includes('onChangeFaculty={handleChangeFaculty}'), 'AppOverlaysHost must wire onChangeFaculty={handleChangeFaculty}');
  assert.ok(profileMapActionsSrc.includes('delete basePrefs.faculty'), 'onChangeFaculty must clear old faculty from app_prefs when unset');
  assert.ok(profileMapActionsSrc.includes('basePrefs.graduationSettings = nextGradSettings'), 'onChangeFaculty must sync recalculated CAP limit');

  const ttSrc = fs.readFileSync(path.join(ROOT, 'src', 'components', 'TimetableChapter.tsx'), 'utf8');
  assert.ok(ttSrc.includes('addSlotFacultyScope'), 'TimetableChapter empty-slot picker must support faculty scope toggle');
  assert.ok(ttSrc.includes('matchesStudentFaculty(item.facultyName, item.category, studentFaculty)'), 'TimetableChapter must filter empty-slot candidates by student faculty');
});

test('R2 syllabus tags (試験なし, 持ち込み可, ハイブリッド, 対面) match both main filters and tag chips', () => {
  const index = buildCourseSearchIndex('ritsumei', [
    {
      courseCode: 'RITS101',
      title: '教育原理',
      professor: '山内 清郎',
      room: '',
      campus: '衣笠キャンパス',
      faculty: '法学部',
      day: 2,
      period: 5,
      credits: 2,
      category: '専門選択',
      evalBreakdown: '',
      examInfo: '',
      tags: ['対面', '試験なし', '持ち込み可'],
      overallRating: 0,
      easinessRating: 0,
      fulfillmentRating: 0,
      reviewCount: 0,
    },
    {
      courseCode: 'RITS102',
      title: '法学入門',
      professor: '田中 太郎',
      room: '',
      campus: '衣笠キャンパス',
      faculty: '法学部',
      day: 0,
      period: 1,
      credits: 2,
      category: '専門必修',
      evalBreakdown: '平常点 40% / テスト 60%',
      examInfo: '',
      tags: ['ハイブリッド', 'lang:日本語'],
      overallRating: 0,
      easinessRating: 0,
      fulfillmentRating: 0,
      reviewCount: 0,
    },
    {
      courseCode: 'RITS103',
      title: 'Comparative Law',
      professor: 'Jane Doe',
      room: '',
      campus: '衣笠キャンパス',
      faculty: '法学部',
      day: 3,
      period: 2,
      credits: 2,
      category: '専門選択',
      evalBreakdown: '',
      examInfo: '',
      tags: ['対面', '楽単傾向', 'lang:English'],
      overallRating: 0,
      easinessRating: 0,
      fulfillmentRating: 0,
      reviewCount: 0,
    },
  ]);

  assert.deepEqual(
    queryCourseSearchIndex(index, { v10Filter: 'no_exam' }).hits.map((h) => h.courseCode),
    ['RITS101']
  );
  assert.deepEqual(
    queryCourseSearchIndex(index, { tagFilter: '#持込可' }).hits.map((h) => h.courseCode),
    ['RITS101']
  );
  assert.deepEqual(
    queryCourseSearchIndex(index, { tagFilter: '#出席重視' }).hits.map((h) => h.courseCode),
    ['RITS102']
  );
  assert.deepEqual(
    queryCourseSearchIndex(index, { tagFilter: 'ハイブリッド' }).hits.map((h) => h.courseCode),
    ['RITS102']
  );
  assert.deepEqual(
    queryCourseSearchIndex(index, { tagFilter: '英語開講' }).hits.map((h) => h.courseCode),
    ['RITS103']
  );
  assert.equal(
    queryCourseSearchIndex(index, { sortBy: 'rakutan' }).hits[0]?.courseCode,
    'RITS103'
  );
});
