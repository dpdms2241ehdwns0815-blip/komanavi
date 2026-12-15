import { IS_DEMO_SEED_ENABLED } from '@/data/seedCore';
import { RITSUMEI_SYLLABUS, type SyllabusCourseEntry } from '@/data/syllabus';
import { getSupportedUniversity } from '@/data/universities';
import { normalizeCourseSearchText } from '@/lib/textNormalize';
import type { CourseCategory, CourseUserReview, TimetableCourse } from '@/types/komanavi';

export interface CourseCatalogItem extends SyllabusCourseEntry {
  id?: string;
  universityId?: string;
  universityName: string;
  facultyName?: string;
  campusName?: string;
  academicYear?: string;
  syllabusUrl?: string;
  category: CourseCategory;
  overallRating: number;
  easinessRating: number;
  fulfillmentRating: number;
  workloadRating: number; // 5 = light workload
  attendancePolicy: string;
  aiStudyTips: string[];
  aiModelUsed?: string;
  aiQualityTier?: 'standard' | 'high';
  lastAiSyncedAt: string;
  copyrightSafeNotice: string;
  userReviews: CourseUserReview[];
}

function inferDemoFacultyName(courseCode: string): string {
  const code = courseCode.toUpperCase();
  if (code.startsWith('LAW')) return '法学部';
  if (code.startsWith('ECN')) return '経済学部';
  if (code.startsWith('BUS')) return '経営学部';
  if (code.startsWith('INF') || code.startsWith('DAT')) return '情報理工学部';
  if (code.startsWith('WAS-POL')) return '政治経済学部';
  if (code.startsWith('GEN') || code.startsWith('ENG') || code.startsWith('SEM') || code.includes('GEN')) {
    return '全学共通';
  }
  return '全学共通';
}

export const INITIAL_COURSE_CATALOG: CourseCatalogItem[] = applyReleaseCatalogPolicy(
  RITSUMEI_SYLLABUS.map((item, idx) => ({
    ...item,
    universityName: '立命館大学',
    facultyName: inferDemoFacultyName(item.courseCode),
    category:
      item.courseCode.startsWith('LAW')
        ? '専門必修'
        : item.courseCode.startsWith('ENG')
          ? '外国語'
          : item.courseCode.startsWith('GEN')
            ? '教養'
            : '専門選択',
    overallRating: [4.6, 4.1, 4.8, 4.5, 4.2, 3.9, 4.7, 4.6][idx % 8],
    easinessRating: [4.8, 3.3, 4.9, 4.4, 4.0, 3.1, 4.2, 4.7][idx % 8],
    fulfillmentRating: [4.4, 4.5, 4.6, 4.7, 4.3, 4.4, 4.8, 4.2][idx % 8],
    workloadRating: [4.1, 3.8, 4.7, 3.6, 4.2, 3.2, 4.0, 4.6][idx % 8],
    attendancePolicy: item.tags.includes('#出席重視') ? '出席重視 · リアクション提出' : '試験・課題中心',
    aiStudyTips: [
      `${item.evalBreakdown} — 公開シラバスの評価比率に沿った重点対策が有効です。`,
      `${item.examInfo} — 配布資料の章末キーワードと論点の整理を中心に復習推奨。`,
      item.tags.includes('#六法持込可')
        ? '条文索引・インデックス貼付ルールや書き込み可否を事前に確認しておくと安心。'
        : '過去問PDFの転載は行わず、構造化された出題傾向・評価ポイントのみを要約しています。',
    ],
    lastAiSyncedAt: '2026/11/29 定期AI更新済',
    copyrightSafeNotice: '公開シラバス＋AI構造化要約＋在学生レビュー · 試験問題PDF等の著作物転載なし',
    userReviews: [
      {
        id: `cr_${item.courseCode}_1`,
        authorLabel: '匿名 · Lv.8 3回生',
        overall: [5, 4, 5, 5, 4, 4, 5, 5][idx % 8],
        easiness: [5, 3, 5, 4, 4, 3, 4, 5][idx % 8],
        fulfillment: [4, 5, 5, 5, 4, 4, 5, 4][idx % 8],
        workload: [4, 4, 5, 4, 4, 3, 4, 5][idx % 8],
        attendance: item.tags.includes('#出席重視') ? '毎回提出' : '自由出席',
        examFormat: item.examInfo,
        comment: item.sampleReview,
        createdAt: '2026/11',
      },
    ],
  }))
);

export const TIMETABLE_CORE_CATALOG: CourseCatalogItem[] = [
  {
    courseCode: 'LAW1010',
    universityName: '立命館大学',
    facultyName: '法学部',
    day: 0,
    period: 2,
    campus: '衣笠',
    title: '民法総則Ⅰ',
    professor: '佐藤 健一',
    room: '以学館2号',
    credits: 2,
    category: '専門必修',
    evalBreakdown: '期末筆記 70% / 平常点 30%',
    examInfo: '7/21 火 2限 · 筆記 · 六法持込可',
    tags: ['#六法持込可', '#過去問重視', '#レジュメ充実'],
    summary: {
      jp: '意思表示の瑕疵・代理・時効を中心に民法総則の事例処理力を養う法学部コア講義。',
      en: 'Core civil law general principles course focusing on legal capacity, agency, and prescription.',
    },
    sampleReview: 'レジュメの太字判例と93〜96条の要件・効果を表にしておくと本番で迷わない。',
    overallRating: 4.5,
    easinessRating: 3.9,
    fulfillmentRating: 4.7,
    workloadRating: 3.8,
    attendancePolicy: 'リアクションペーパー確認あり',
    aiStudyTips: [
      '意思表示の瑕疵 93条〜96条 と第三者保護規定の適用関係が頻出論点です。',
      '六法持ち込み可のため、重要条文の準用関係だけ条文番号で整理しておくと効率的です。',
    ],
    lastAiSyncedAt: '2026/11/29 定期AI更新済',
    copyrightSafeNotice: '公開シラバス＋AI構造化要約＋在学生レビュー · 著作物転載なし',
    userReviews: [
      {
        id: 'cr_law1010_1',
        authorLabel: '匿名 · Lv.9 4回生',
        overall: 5,
        easiness: 4,
        fulfillment: 5,
        workload: 4,
        attendance: 'リアクション形式',
        examFormat: '筆記 · 六法持込可',
        comment: '出席はリアクションペーパー形式。過去問通り事例問題が出題されるのでレジュメ中心で安定。',
        createdAt: '2026/11',
      },
    ],
  },
  {
    courseCode: 'LAW1020',
    universityName: '立命館大学',
    facultyName: '法学部',
    day: 1,
    period: 2,
    campus: '衣笠',
    title: '憲法Ⅰ',
    professor: '高橋 誠',
    room: '以学館1号',
    credits: 2,
    category: '専門必修',
    evalBreakdown: '期末論述 80% / 小課題 20%',
    examInfo: '7/22 水 2限 · 論述試験',
    tags: ['#論述中心', '#判例百選必須'],
    summary: {
      jp: '基本的人権の保障と違憲審査基準の枠組みを主要最高裁判例から学ぶ基幹科目。',
      en: 'Constitutional rights & judicial review standards taught through landmark Supreme Court cases.',
    },
    sampleReview: '判例百選の事実概要→争点→判旨と審査基準の流れを200字でまとめる練習が効く。',
    overallRating: 4.4,
    easinessRating: 3.5,
    fulfillmentRating: 4.8,
    workloadRating: 3.6,
    attendancePolicy: '小課題提出で確認',
    aiStudyTips: [
      '表現の自由・法の下の平等・信教の自由における厳格・中間・合理性の審査基準の使い分けが鍵。',
      'マクリーン事件・薬事法違憲判決など頻出判例の規範部分を簡潔に言語化しておきましょう。',
    ],
    lastAiSyncedAt: '2026/11/29 定期AI更新済',
    copyrightSafeNotice: '公開シラバス＋AI構造化要約＋在学生レビュー · 著作物転載なし',
    userReviews: [
      {
        id: 'cr_law1020_1',
        authorLabel: '匿名 · Lv.8 3回生',
        overall: 4,
        easiness: 3,
        fulfillment: 5,
        workload: 4,
        attendance: '小課題あり',
        examFormat: '論述試験',
        comment: '判例百選の結論と理由付けを簡潔に書くと高評価がつきやすいです。',
        createdAt: '2026/11',
      },
    ],
  },
  {
    courseCode: 'ENG1011',
    universityName: '立命館大学',
    facultyName: '全学共通',
    day: 1,
    period: 3,
    campus: '衣笠',
    title: 'Academic English',
    professor: 'M. Miller',
    room: '敬学館204',
    credits: 2,
    category: '外国語',
    evalBreakdown: '授業参加 50% / プレゼン 50%',
    examInfo: '最終週プレゼン発表',
    tags: ['#テストなし', '#出席厳格', '#英語開講'],
    summary: {
      jp: '英語論文の要約と3分間プレゼンテーションを行う少人数コミュニケーション演習。',
      en: 'Small-group academic discussion and 3-minute structured presentation seminar.',
    },
    sampleReview: 'ペアワーク中心で雰囲気◎。4回欠席で即アウトなので出席管理だけは注意。',
    overallRating: 4.7,
    easinessRating: 4.3,
    fulfillmentRating: 4.6,
    workloadRating: 4.0,
    attendancePolicy: '出席厳格 · 4回欠席注意',
    aiStudyTips: [
      'ペーパーテストがないため毎回の授業参加と期日内のショートプレゼン準備が直結します。',
      'スライド構成 Hook → 3 Points → Conclusion をテンプレート化すると時短になります。',
    ],
    lastAiSyncedAt: '2026/11/29 定期AI更新済',
    copyrightSafeNotice: '公開シラバス＋AI構造化要約＋在学生レビュー · 著作物転載なし',
    userReviews: [
      {
        id: 'cr_eng1011_1',
        authorLabel: '匿名 · Lv.7 2回生',
        overall: 5,
        easiness: 4,
        fulfillment: 5,
        workload: 4,
        attendance: '毎回確認',
        examFormat: '最終プレゼン',
        comment: 'ペアワーク中心で雰囲気◎。4回欠席で即アウトなので注意。',
        createdAt: '2026/11',
      },
    ],
  },
  {
    courseCode: 'SEM1001',
    universityName: '立命館大学',
    facultyName: '全学共通',
    day: 2,
    period: 3,
    campus: '衣笠',
    title: '基礎演習ゼミ',
    professor: '中村 裕子',
    room: '修学館301',
    credits: 2,
    category: '専門必修',
    evalBreakdown: '報告発表 50% / 期末レポート 50%',
    examInfo: '期末レポート 3,000字',
    tags: ['#テストなし', '#少人数ゼミ'],
    summary: {
      jp: '文献検索・引用ルール・ディスカッションの基礎を少人数で身につける1〜2回生ゼミ。',
      en: 'Introductory seminar training academic citation, literature review, and debate.',
    },
    sampleReview: '少人数で先輩や友人とも仲良くなれる必修ゼミ。',
    overallRating: 4.8,
    easinessRating: 4.6,
    fulfillmentRating: 4.8,
    workloadRating: 4.2,
    attendancePolicy: 'ゼミ出席必須',
    aiStudyTips: [
      '先行研究の要約と自分のリサーチクエスチョンを1つ立てると発表評価が上がります。',
    ],
    lastAiSyncedAt: '2026/11/29 定期AI更新済',
    copyrightSafeNotice: '公開シラバス＋AI構造化要約＋在学生レビュー · 著作物転載なし',
    userReviews: [],
  },
  {
    courseCode: 'DAT1005',
    universityName: '立命館大学',
    facultyName: '全学共通',
    day: 3,
    period: 2,
    campus: '衣笠',
    title: 'データサイエンス入門',
    professor: '鈴木 翔太',
    room: '諒友館402',
    credits: 2,
    category: '教養',
    evalBreakdown: 'オンライン小テスト 50% / 期末CBT 50%',
    examInfo: '7/24 金 2限 · CBT選択式',
    tags: ['#CBT試験', '#楽単傾向', '#オンデマンド補助'],
    summary: {
      jp: '相関・回帰・確率分布の基礎を身近な社会データで学ぶ文理共通データリテラシー科目。',
      en: 'Cross-faculty data literacy course covering correlation, regression, and probability.',
    },
    sampleReview: 'オンデマンド小テストを毎週忘れずに解けばA+狙える。',
    overallRating: 4.4,
    easinessRating: 4.7,
    fulfillmentRating: 4.1,
    workloadRating: 4.5,
    attendancePolicy: 'オンライン小テスト代替',
    aiStudyTips: [
      '平均・分散・標準偏差と相関係数の解釈・疑似相関の区別がCBT頻出です。',
      '毎週の小テスト問題を復習用メモに残しておくと期末直前の見直しが5分で済みます。',
    ],
    lastAiSyncedAt: '2026/11/29 定期AI更新済',
    copyrightSafeNotice: '公開シラバス＋AI構造化要約＋在学生レビュー · 著作物転載なし',
    userReviews: [],
  },
  {
    courseCode: 'ECN2010',
    universityName: '立命館大学',
    facultyName: '経済学部',
    day: 4,
    period: 3,
    campus: '衣笠',
    title: '日本経済史',
    professor: '山本 隆',
    room: '存心館305',
    credits: 2,
    category: '専門選択',
    evalBreakdown: '期末筆記 100%',
    examInfo: '7/25 土 3限 · 持込不可筆記',
    tags: ['#持込不可', '#板書重視'],
    summary: {
      jp: '明治維新から高度経済成長期までの産業構造・金融制度の変遷を通史で解説。',
      en: 'Economic history of modern Japan from Meiji industrialization to postwar growth.',
    },
    sampleReview: '板書量が多いのでノート共有がおすすめ。',
    overallRating: 4.0,
    easinessRating: 3.2,
    fulfillmentRating: 4.3,
    workloadRating: 3.5,
    attendancePolicy: '板書ノート重要',
    aiStudyTips: [
      '年代ごとの政策転換・松方財政・傾斜生産方式・ドッジライン等を因果関係で整理しましょう。',
    ],
    lastAiSyncedAt: '2026/11/29 定期AI更新済',
    copyrightSafeNotice: '公開シラバス＋AI構造化要約＋在学生レビュー · 著作物転載なし',
    userReviews: [],
  },
];

export const NATIONAL_SAMPLE_COURSES: CourseCatalogItem[] = [
  {
    courseCode: 'UT-GEN101',
    universityName: '東京大学',
    day: 1,
    period: 2,
    campus: '駒場',
    title: '社会科学と法入門',
    professor: '森田 智宏',
    room: '900番教室',
    credits: 2,
    category: '教養',
    evalBreakdown: '期末試験 80% / 小レポート 20%',
    examInfo: '筆記試験 · 参照物不可',
    tags: ['#論述中心', '#人気教養'],
    summary: {
      jp: '現代社会の制度設計を法的視点から概観する総合科目。講義ノートの論点整理が重要。',
      en: 'Foundational social science and law survey graded primarily by final essay exam.',
    },
    sampleReview: 'レジュメの全体構造を把握しておくと論述が書きやすい。',
    overallRating: 4.5,
    easinessRating: 3.8,
    fulfillmentRating: 4.7,
    workloadRating: 3.9,
    attendancePolicy: '小レポート提出時のみ確認',
    aiStudyTips: [
      '公開シラバス上の到達目標に沿った基礎概念の対比説明の論述練習が有効です。',
      '小レポートの加点を確実に取り、期末の負荷を下げるのが定石です。',
    ],
    lastAiSyncedAt: '2026/11/29 定期AI更新済',
    copyrightSafeNotice: '公開シラバス＋AI構造化要約 · 著作物転載なし',
    userReviews: [
      {
        id: 'cr_ut_1',
        authorLabel: '匿名 · Lv.7 2回生',
        overall: 5,
        easiness: 4,
        fulfillment: 5,
        workload: 4,
        attendance: '自由',
        examFormat: '筆記試験',
        comment: '講義の語り口が明快で教養科目の中でも満足度が高いです。',
        createdAt: '2026/11',
      },
    ],
  },
  {
    courseCode: 'WAS-POL202',
    universityName: '早稲田大学',
    day: 2,
    period: 3,
    campus: '早稲田',
    title: '現代政治分析',
    professor: '石田 晃司',
    room: '3号館302',
    credits: 2,
    category: '専門選択',
    evalBreakdown: '期末レポート 70% / オンライン小テスト 30%',
    examInfo: '期末レポート 2,500字',
    tags: ['#テストなし', '#オンライン課題', '#A+率高め'],
    summary: {
      jp: '選挙制度と政党政治の国際比較をデータで検証する科目。レポートの引用基準が明確。',
      en: 'Comparative political analysis using empirical datasets; final paper + online quizzes.',
    },
    sampleReview: '毎回のオンライン小テストを期限内に解けば好成績が安定します。',
    overallRating: 4.6,
    easinessRating: 4.4,
    fulfillmentRating: 4.6,
    workloadRating: 4.2,
    attendancePolicy: 'LMS小テストで確認',
    aiStudyTips: [
      '公開シラバスの参考文献リストから1〜2冊を引用してレポート構成を組むと高評価になりやすい傾向。',
      'オンライン小テストの締切管理が成績安定のポイントです。',
    ],
    lastAiSyncedAt: '2026/11/29 定期AI更新済',
    copyrightSafeNotice: '公開シラバス＋AI構造化要約 · 著作物転載なし',
    userReviews: [
      {
        id: 'cr_was_1',
        authorLabel: '匿名 · Lv.8 3回生',
        overall: 5,
        easiness: 4,
        fulfillment: 5,
        workload: 4,
        attendance: 'オンライン課題',
        examFormat: '期末レポート',
        comment: 'テーマが現代的で書きやすく、ゼミ選びの参考にもなりました。',
        createdAt: '2026/11',
      },
    ],
  },
];

function applyReleaseCatalogPolicy(items: CourseCatalogItem[]): CourseCatalogItem[] {
  if (IS_DEMO_SEED_ENABLED) return items;
  return [];
}

export const ALL_INITIAL_COURSE_CATALOG: CourseCatalogItem[] = applyReleaseCatalogPolicy([
  ...TIMETABLE_CORE_CATALOG,
  ...INITIAL_COURSE_CATALOG,
  ...NATIONAL_SAMPLE_COURSES,
].map((item) => ({
  ...item,
  facultyName: item.facultyName ?? inferDemoFacultyName(item.courseCode),
})));

export function findCatalogEntryForCourse(
  catalog: CourseCatalogItem[],
  course: Pick<TimetableCourse, 'courseCode' | 'name' | 'prof'>,
  universityName?: string
): CourseCatalogItem | null {
  const university = universityName ? getSupportedUniversity(universityName) : undefined;
  if (universityName && !university) return null;
  const searchPool = catalog.filter((c) => {
    const courseUniversity = getSupportedUniversity(c.universityId || c.universityName);
    return courseUniversity && (!university || courseUniversity.id === university.id);
  });

  if (course.courseCode) {
    const codeNorm = course.courseCode.trim().toUpperCase();
    const byCode = searchPool.find((c) => c.courseCode.trim().toUpperCase() === codeNorm);
    if (byCode) return byCode;
  }
  const cleanTitle = (s: string) =>
    normalizeCourseSearchText(
      s.replace(/[ⅠⅡⅢⅣⅤⅥ]/g, (m) => ({ 'Ⅰ': '1', 'Ⅱ': '2', 'Ⅲ': '3', 'Ⅳ': '4', 'Ⅴ': '5', 'Ⅵ': '6' }[m] ?? m))
    ).replace(/\s+/g, '');
  const cleanProf = (s: string) => normalizeCourseSearchText(s).replace(/[\s・]/g, '');
  const targetTitle = cleanTitle(course.name);
  const targetProf = cleanProf(course.prof);

  const byTitleAndProf = searchPool.find(
    (c) => cleanTitle(c.title) === targetTitle && targetProf && cleanProf(c.professor).includes(targetProf)
  );
  if (byTitleAndProf) return byTitleAndProf;

  const byExactTitle = searchPool.find((c) => cleanTitle(c.title) === targetTitle);
  if (byExactTitle) return byExactTitle;

  return (
    searchPool.find((c) => {
      const ct = cleanTitle(c.title);
      return targetTitle.length >= 2 && (ct.includes(targetTitle) || targetTitle.includes(ct));
    }) ?? null
  );
}
