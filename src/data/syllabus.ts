import type { CampusName } from '@/types/komanavi';

export interface SyllabusCourseEntry {
  courseCode: string;
  day: number; // 0..4
  period: number; // 1..5
  campus: CampusName;
  title: string;
  room: string;
  professor: string;
  credits: number;
  evalBreakdown: string;
  examInfo: string;
  tags: string[];
  summary: {
    jp: string;
    en: string;
  };
  sampleReview: string;
}

export const RITSUMEI_SYLLABUS: SyllabusCourseEntry[] = [
  {
    courseCode: 'LAW1021',
    day: 0,
    period: 1,
    campus: '衣笠',
    title: 'リーガル・ライティング',
    professor: '松田 健太郎',
    room: '以学館103',
    credits: 2,
    evalBreakdown: '平常点 60% / 期末課題 40%',
    examInfo: '期末レポート提出',
    tags: ['#テストなし', '#出席重視', '#楽単傾向'],
    summary: {
      jp: '法的文章の基本構成と判例引用ルールを学ぶ導入科目。毎週の小課題提出が成績の軸。',
      en: 'Introductory legal writing & citation course graded mainly via weekly short tasks and attendance.',
    },
    sampleReview: 'テストがなく毎週のミニ課題を期限通りに出せばA+が狙いやすい。',
  },
  {
    courseCode: 'LAW2040',
    day: 0,
    period: 3,
    campus: '衣笠',
    title: '行政法総論Ⅰ',
    professor: '西村 祐子',
    room: '存心館201',
    credits: 2,
    evalBreakdown: '期末筆記 100%',
    examInfo: '7/21(火) 3限 · 筆記(六法持込可)',
    tags: ['#六法持込可', '#論述100%', '#レジュメ充実'],
    summary: {
      jp: '行政行為の効力と行政手続法を体系的に解説。レジュメの事例解説が分かりやすい。',
      en: 'Administrative law fundamentals; 100% essay exam with statutory book allowed.',
    },
    sampleReview: '出席点はないが期末は配布レジュメの論点からそのまま出題される。',
  },
  {
    courseCode: 'GEN1102',
    day: 1,
    period: 1,
    campus: '衣笠',
    title: '京都文化と観光論',
    professor: '藤原 直樹',
    room: '敬学館101',
    credits: 2,
    evalBreakdown: '平常点 100% (リアクションペーパー)',
    examInfo: '試験なし (毎時コメント提出)',
    tags: ['#テストなし', '#出席重視', '#留学生人気'],
    summary: {
      jp: '京都の歴史遺産と現代観光産業の課題をフィールド視点で学ぶ教養講義。',
      en: 'Liberal arts course on Kyoto heritage & tourism; graded 100% by weekly reaction papers.',
    },
    sampleReview: '1限だけど内容が面白く、テスト期間の負担が減るので履修推奨。',
  },
  {
    courseCode: 'BUS2110',
    day: 2,
    period: 2,
    campus: 'OIC',
    title: 'マーケティング戦略論',
    professor: '佐伯 恵美',
    room: 'A棟204',
    credits: 2,
    evalBreakdown: 'グループ発表 40% / レポート 60%',
    examInfo: '最終週グループプレゼン',
    tags: ['#テストなし', '#グループワーク', '#A+率高め'],
    summary: {
      jp: '実在企業のブランド戦略をケーススタディ形式で分析する実践科目。',
      en: 'Case-study based marketing strategy course with group presentations and final report.',
    },
    sampleReview: '実例が多く就活のESネタにも使える人気講義。',
  },
  {
    courseCode: 'INF1050',
    day: 2,
    period: 4,
    campus: 'BKC',
    title: '統計データ解析基礎',
    professor: '大森 崇史',
    room: 'コラーニングハウスⅠ',
    credits: 2,
    evalBreakdown: 'オンライン小テスト 50% / 期末CBT 50%',
    examInfo: '7/23(木) 4限 · CBT(資料持込可)',
    tags: ['#持込可', '#オンデマンド補助', '#理系基礎'],
    summary: {
      jp: 'RとExcelを用いた記述統計・仮説検定の基礎をハンズオンで習得。',
      en: 'Hands-on introductory statistics using Excel/R with open-note CBT exam.',
    },
    sampleReview: '小テストを落とさなければ安定して好成績が取れる。',
  },
  {
    courseCode: 'LAW2210',
    day: 3,
    period: 3,
    campus: '衣笠',
    title: '刑法各論Ⅰ',
    professor: '井上 雅之',
    room: '以学館2号',
    credits: 2,
    evalBreakdown: '中間小テスト 20% / 期末試験 80%',
    examInfo: '7/24(金) 3限 · 筆記(六法持込可)',
    tags: ['#六法持込可', '#過去問重視'],
    summary: {
      jp: '財産犯を中心とした各論の判例・学説対立を丁寧に整理する法学部コア科目。',
      en: 'Core criminal law seminar covering property offenses and Supreme Court precedents.',
    },
    sampleReview: '判例百選の規範をそのまま書けるように練習すると高得点。',
  },
  {
    courseCode: 'ENG2030',
    day: 4,
    period: 2,
    campus: '衣笠',
    title: 'Global Media Discussion',
    professor: 'E. Carter',
    room: '清心館302',
    credits: 2,
    evalBreakdown: '授業参加 50% / 最終プレゼン 50%',
    examInfo: '英語スピーチ発表',
    tags: ['#英語開講', '#出席重視', '#テストなし'],
    summary: {
      jp: '国際ニュースを題材に英語でディスカッションを行う少人数演習。',
      en: 'Small-group English discussion seminar analyzing global news topics; no written final.',
    },
    sampleReview: '欠席4回で即不可になるので出席管理が必須。雰囲気はとても良い。',
  },
  {
    courseCode: 'ECN1040',
    day: 4,
    period: 4,
    campus: '衣笠',
    title: '現代社会とファイナンス',
    professor: '村上 俊介',
    room: '存心館102',
    credits: 2,
    evalBreakdown: '小レポート 30% / 期末マークシート 70%',
    examInfo: '7/25(土) 4限 · マークシート',
    tags: ['#楽単傾向', '#持込不可', '#教養推奨'],
    summary: {
      jp: '身近な金利・為替・資産形成の仕組みを初心者向けに解説する入門科目。',
      en: 'Accessible introduction to interest rates, FX, and personal finance; multiple-choice final.',
    },
    sampleReview: '配布プリントの太字とグラフを確認しておけばマーク試験は余裕。',
  },
];
