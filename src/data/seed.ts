import { RITSUMEI_CAMPUSES } from '@/data/universities';
import type {
  BoardDirectoryItem,
  CampusCrowdSpot,
  CampusMapData,
  CampusName,
  DmThread,
  FriendNote,
  GraduationSettings,
  KomaProfile,
  KomaThread,
  MiniGatherCard,
  NoticeItem,
  PlanCode,
  PostItem,
  TimetableCourse,
} from '@/types/komanavi';

export const INITIAL_BOARD_DIRECTORY: BoardDirectoryItem[] = [
  { id: 'b1', name: '何でも板', minor: false, fav: true },
  { id: 'b2', name: '新入生板', minor: false, fav: true },
  { id: 'b3', name: '履修・過去問', minor: false, fav: true },
  { id: 'b4', name: 'サークル・部活', minor: false, fav: false },
  { id: 'b5', name: 'フリマ・譲ります', minor: false, fav: false },
  { id: 'b6', name: '留学生板', minor: false, fav: false },
  { id: 'b7', name: 'バイト・生活', minor: false, fav: true },
  { id: 'b8', name: '落とし物・情報', minor: false, fav: false },
  { id: 'b9', name: '法学部・院試', minor: true, fav: true },
  { id: 'b10', name: '衣笠カフェ部', minor: true, fav: false },
];

export const INITIAL_NOTICES: NoticeItem[] = [
  {
    id: 'n1',
    important: true,
    tag: '重要 · 交通',
    title: 'JR嵯峨野線 ダイヤ乱れ · 遅延証明発行中',
    time: '08:25',
    detail:
      '嵯峨嵐山〜二条駅間の信号確認により約15分の遅れが発生しています。1限遅刻時はJR遅延証明書をmanaba+Rから提出してください。',
  },
  {
    id: 'n2',
    important: false,
    tag: '大学公式',
    title: '2027年度春学期 履修登録確認・取消期間 · 5/1締切',
    time: '本日',
    detail:
      'Web履修システムにて登録科目の最終確認および履修取消申請が可能です。CAP上限 22単位 を超過していないか必ず確認してください。',
  },
  {
    id: 'n3',
    important: false,
    tag: '履修中',
    title: '憲法Ⅰ 第4回レジュメPDF公開のお知らせ',
    time: '昨日',
    detail:
      '来週火曜2限「憲法Ⅰ · 以学館1号ホール」の配布レジュメがmanaba+Rにアップロードされました。',
  },
];

export const INITIAL_POSTS: PostItem[] = [
  {
    id: 'p1',
    board: '履修・過去問',
    author: '匿名',
    authorRankBadge: 'Lv.13 助教',
    anon: true,
    time: '12分前',
    createdMinutesAgo: 12,
    title: '憲法Ⅰのレジュメ、第3回だけ印刷し忘れた人いる？',
    body: '以学館のコピー機が10:35時点で長蛇の列で間に合わなかった…。\n第3回の重要判例3つだけ要点教えてくれると本当に助かります！',
    likes: 38,
    liked: false,
    reports: 0,
    reportedByMe: false,
    blinded: false,
    hidden: false,
    comments: [
      { id: 'c1', author: '匿名1', authorRankBadge: 'Lv.10 留年', anonNum: 1, text: 'マクリーン事件と薬事法違憲判決の2つがメインでしたよ！', time: '8分前' },
      { id: 'c2', author: '匿名2', authorRankBadge: 'Lv.8 3回生', anonNum: 2, text: 'manaba+Rのコンテンツ欄にまだPDF残ってるから昼休みに刷れるはず。', time: '3分前' },
      { id: 'c2b', author: '主', authorRankBadge: 'Lv.13 助教', isOp: true, text: 'お二人とも本当にありがとうございます！昼休みに確認します🙏', time: '2分前' },
    ],
  },
  {
    id: 'p2',
    board: 'バイト・生活',
    author: '匿名',
    authorRankBadge: 'Lv.11 院生',
    anon: true,
    time: '34分前',
    createdMinutesAgo: 34,
    title: '衣笠キャンパスの昼休み、12:15に並ばず入れる穴場どこ？',
    body: '存心館食堂が毎日激混みで3限にギリギリになります。\n北野白梅町方面や西門周辺で回転早いお店があれば教えてください。',
    likes: 54,
    liked: true,
    reports: 1,
    reportedByMe: false,
    blinded: false,
    hidden: false,
    comments: [
      { id: 'c3', author: '匿名1', authorRankBadge: 'Lv.9 4回生', anonNum: 1, text: '西門出てすぐの定食屋は12:20過ぎると一気に空きます！', time: '19分前' },
    ],
  },
  {
    id: 'p3',
    board: 'サークル・部活',
    author: '新歓実行委員 · 非公式任意団体',
    authorRankBadge: 'Lv.4 高校生',
    anon: false,
    time: '51分前',
    createdMinutesAgo: 51,
    title: '非公式・任意団体 今夜20時から学外交流パーティー参加者募集！',
    body: 'インカレ団体主催の交流イベントです。外部SNSアカウントから詳細を送るのでDMください。',
    likes: 3,
    liked: false,
    reports: 29,
    reportedByMe: false,
    blinded: false,
    hidden: false,
    comments: [
      { id: 'c4', author: '匿名1', authorRankBadge: 'Lv.15 総長', anonNum: 1, text: '大学非公認の外部勧誘っぽいので注意。通報29件まで来てる。', time: '14分前' },
    ],
  },
  {
    id: 'p4',
    board: '履修・過去問',
    author: '匿名',
    authorRankBadge: 'Lv.15 総長',
    anon: true,
    time: '2時間前',
    createdMinutesAgo: 120,
    title: '民法総則 中間レポートの出題傾向と参考文献まとめ',
    body: '例年通り、意思表示の瑕疵・民法93条〜96条の事例問題が1問出ます。\n判例百選Ⅰの該当箇所と教科書第4章を押さえておけばA評価は堅いです。',
    likes: 91,
    liked: false,
    reports: 0,
    reportedByMe: false,
    blinded: false,
    hidden: false,
    comments: [
      { id: 'c5', author: '匿名1', authorRankBadge: 'Lv.7 2回生', anonNum: 1, text: '神すぎる…保存しました！ありがとうございます！', time: '1時間前' },
    ],
  },
  {
    id: 'p5',
    board: '留学生板',
    author: '匿名',
    authorRankBadge: 'Lv.9 4回生',
    anon: true,
    time: '3時間前',
    createdMinutesAgo: 180,
    title: '北区役所での国民健康保険・減免申請の持ち物チェックリスト',
    body: '4月入学の留学生向けに学生証・在留カード・パスポートの3点セットと窓口の混雑時間帯をまとめました。日本語・English要約に対応しています。',
    likes: 47,
    liked: false,
    reports: 0,
    reportedByMe: false,
    blinded: false,
    hidden: false,
    comments: [],
  },
  {
    id: 'p6',
    board: '何でも板',
    author: '匿名',
    authorRankBadge: 'Lv.7 2回生',
    anon: true,
    time: '22分前',
    createdMinutesAgo: 22,
    title: '図書館の個人ブース、何時に行けばコンセント席確保できる？',
    body: 'テスト2週間前になってから10時頃にはもう満席で困ってます。\n朝開館直後なら空いてますか？',
    likes: 29,
    liked: false,
    reports: 0,
    reportedByMe: false,
    blinded: false,
    hidden: false,
    comments: [
      { id: 'c6', author: '匿名1', authorRankBadge: 'Lv.10 留年', anonNum: 1, text: '8:50に並べば窓際コンセント席ほぼ取れますよ！', time: '15分前' },
    ],
  },
  {
    id: 'p7',
    board: '新入生板',
    author: '匿名',
    authorRankBadge: 'Lv.6 新入生',
    anon: true,
    time: '45分前',
    createdMinutesAgo: 45,
    title: '1回生です、第二外国語の教科書って生協とフリマどっちがいい？',
    body: '書き込みなしの中古が見つかるなら学内フリマの方が安いですか？',
    likes: 24,
    liked: false,
    reports: 0,
    reportedByMe: false,
    blinded: false,
    hidden: false,
    comments: [
      { id: 'c7', author: '匿名1', authorRankBadge: 'Lv.11 院生', anonNum: 1, text: 'シリアルコード未使用確認だけすればフリマ板でも全然OK', time: '30分前' },
    ],
  },
  {
    id: 'p8',
    board: '就活・院試',
    author: '匿名',
    authorRankBadge: 'Lv.14 教授',
    anon: true,
    time: '4時間前',
    createdMinutesAgo: 240,
    title: '28卒夏インターンのガクチカ添削、キャリアセンター使った人いる？',
    body: 'Web面談予約がすぐ埋まるので、利用した感想やおすすめのタイミング知りたいです。',
    likes: 63,
    liked: false,
    reports: 0,
    reportedByMe: false,
    blinded: false,
    hidden: false,
    comments: [],
  },
  {
    id: 'p9',
    board: 'フリマ・譲ります',
    author: '匿名',
    authorRankBadge: 'Lv.8 3回生',
    anon: true,
    time: '5時間前',
    createdMinutesAgo: 300,
    title: 'ポケット六法 2026・書き込みゼロ・1,000円で譲ります',
    body: '衣笠キャンパス西門または図書館前で手渡し希望です。\nコメントかDMください。',
    likes: 18,
    liked: false,
    reports: 0,
    reportedByMe: false,
    blinded: false,
    hidden: false,
    fleaStatus: '募集中',
    fleaSpot: '正門前',
    comments: [],
  },
  {
    id: 'p10',
    board: '落とし物・情報',
    author: '匿名',
    authorRankBadge: 'Lv.14 教授',
    anon: true,
    time: '18分前',
    createdMinutesAgo: 18,
    title: '以学館1Fロッカー横に白いAirPodsケース落ちていました',
    body: '落とし物BOX・総務窓口に届けてあります。心当たりのある方は確認してみてください。',
    likes: 72,
    liked: false,
    reports: 0,
    reportedByMe: false,
    blinded: false,
    hidden: false,
    comments: [],
  },
];

export const INITIAL_PLANS: Record<PlanCode, TimetableCourse[]> = {
  A: [
    {
      id: 't1', day: 0, period: 2, name: '民法総則Ⅰ', room: '以学館2号', prof: '佐藤 健一',
      credits: 2, colorIdx: 0, grade: 'A+', category: '専門必修', courseCode: 'LAW1010', absences: 1, examInfo: '7/21 火 2限 · 筆記 · 六法持込可',
      reviews: ['出席はリアクションペーパー形式。過去問通り事例問題が出題。', 'レジュメの太字部分を覚えれば単位は安定。'],
    },
    {
      id: 't2', day: 1, period: 2, name: '憲法Ⅰ', room: '以学館1号', prof: '高橋 誠',
      credits: 2, colorIdx: 3, grade: 'A', category: '専門必修', courseCode: 'LAW1020', absences: 2, examInfo: '7/22 水 2限 · 論述試験',
      reviews: ['判例百選の結論と理由付けを簡潔に書くと高評価。'],
    },
    {
      id: 't3', day: 1, period: 3, name: 'Academic English', room: '敬学館204', prof: 'M. Miller',
      credits: 2, colorIdx: 1, grade: 'A+', category: '外国語', courseCode: 'ENG1011', absences: 0, examInfo: '最終週プレゼン発表',
      reviews: ['ペアワーク中心で雰囲気◎。4回欠席で即アウトなので注意。'],
    },
    {
      id: 't4', day: 2, period: 3, name: '基礎演習ゼミ', room: '修学館301', prof: '中村 裕子',
      credits: 2, colorIdx: 4, grade: 'A+', category: '専門必修', courseCode: 'SEM1001', absences: 0, examInfo: '期末レポート 3,000字',
      reviews: ['少人数で先輩とも仲良くなれる必修ゼミ。'],
    },
    {
      id: 't5', day: 3, period: 2, name: 'データサイエンス入門', room: '諒友館402', prof: '鈴木 翔太',
      credits: 2, colorIdx: 2, grade: 'A', category: '教養', courseCode: 'DAT1005', absences: 3, examInfo: '7/24 金 2限 · CBT選択式',
      reviews: ['オンデマンド小テストを毎週忘れずに解けばA+狙える。'],
    },
    {
      id: 't6', day: 4, period: 3, name: '日本経済史', room: '存心館305', prof: '山本 隆',
      credits: 2, colorIdx: 6, grade: 'B', category: '専門選択', courseCode: 'ECN2010', absences: 1, examInfo: '7/25 土 3限 · 持込不可筆記',
      reviews: ['板書量が多いのでノート共有がおすすめ。'],
    },
  ],
  B: [
    {
      id: 'tb1', day: 0, period: 1, name: '情報社会論', room: '以学館3号', prof: '伊藤 博文',
      credits: 2, colorIdx: 3, grade: 'A', category: '教養', absences: 0, examInfo: 'Webレポート提出',
      reviews: ['1限だがテストなしで人気が高い。'],
    },
    {
      id: 'tb2', day: 1, period: 2, name: '憲法Ⅰ', room: '以学館1号', prof: '高橋 誠',
      credits: 2, colorIdx: 0, grade: 'A', category: '専門必修', absences: 0, examInfo: '7/22 水 2限 · 論述試験',
      reviews: ['判例百選の結論と理由付けが重要。'],
    },
    {
      id: 'tb3', day: 2, period: 3, name: '基礎演習ゼミ', room: '修学館301', prof: '中村 裕子',
      credits: 2, colorIdx: 4, grade: 'A+', category: '専門必修', absences: 0, examInfo: '期末レポート 3,000字',
      reviews: ['必修ゼミ。'],
    },
    {
      id: 'tb4', day: 3, period: 4, name: '心理学概論', room: '清心館201', prof: '小林 美咲',
      credits: 2, colorIdx: 1, grade: 'A+', category: '自由', absences: 0, examInfo: '期末マークシート',
      reviews: ['楽単として有名。配布プリントから9割出題。'],
    },
  ],
  C: [
    {
      id: 'tc1', day: 1, period: 3, name: 'メディア文化論', room: '充光館102', prof: '渡辺 直樹',
      credits: 2, colorIdx: 5, grade: 'A+', category: '教養', absences: 0, examInfo: '期末エッセイ提出',
      reviews: ['映画・SNS分析が面白く出席点比率が高い。'],
    },
    {
      id: 'tc2', day: 3, period: 2, name: '国際関係入門', room: '恒心館401', prof: '加藤 玲奈',
      credits: 2, colorIdx: 6, grade: 'A', category: '専門選択', absences: 0, examInfo: '記述試験 · レジュメ持込可',
      reviews: ['レジュメ持ち込み可なので安心。'],
    },
  ],
  D: [],
};

export const INITIAL_GRADUATION_SETTINGS: GraduationSettings = {
  gpaScale: '5.0',
  requiredTotalCredits: 124,
  capLimit: 22,
  targetGpa: 4.2,
  priorGpa: 3.95,
  earnedByCategory: {
    '教養': 18,
    '外国語': 8,
    '専門必修': 16,
    '専門選択': 12,
    '自由': 6,
  },
};

export const INITIAL_FRIEND_NOTES: FriendNote[] = [
  { id: 'fn1', threadId: 'dm1', name: 'はるか', doodleIdx: 26, text: 'お昼ごはん一緒に行ける人', remaining: 7, unread: true, friendsOnly: true },
  { id: 'fn2', threadId: 'dm2', name: 'けんじ', doodleIdx: 27, text: '憲法Ⅰレジュメ募集中', remaining: 31, unread: true, friendsOnly: true },
  { id: 'fn3', threadId: 'dm4', name: 'みんそ', doodleIdx: 30, text: 'コーヒー飲みながら課題中', remaining: 49, unread: false, friendsOnly: true },
  { id: 'fn4', threadId: 'dm3', name: 'りょう', doodleIdx: 34, text: '5限終わり駅向かう人', remaining: 4, unread: false, friendsOnly: true },
];

export const INITIAL_DM_THREADS: DmThread[] = [
  {
    id: 'dm1', category: '友だち', name: 'はるか', sub: '法学部 3回生', doodleIdx: 26, unread: true, time: '2分前',
    messages: [
      { from: 'them', text: '2限終わった！もうすぐお昼だね', time: '12:14' },
      { from: 'me', text: 'いま終わった！一緒にお昼食べる？', time: '12:15' },
      { from: 'them', text: 'うん、キャンパス内で合流しよ〜', time: '12:16' },
    ],
  },
  {
    id: 'dm2', category: '友だち', name: 'けんじ', sub: '経営学部 3回生', doodleIdx: 27, unread: true, time: '14分前',
    messages: [
      { from: 'them', text: '来週のゼミ発表、スライド構成だけ今日夜確認しない？', time: '12:04' },
    ],
  },
  {
    id: 'dm3', category: 'サークル', name: '写真同好会 · 衣笠', sub: '公認サークル · 42名', doodleIdx: 4, unread: false, time: '1時間前', officialTier: 'club_certified', officialRole: '公認サークル',
    messages: [
      { from: 'them', text: '今週末の嵐山フォトウォーク、集合は9:30駅改札前です！', time: '11:05' },
      { from: 'me', text: '了解です！フィルムカメラ持っていきます', time: '11:12' },
    ],
  },
  {
    id: 'dm4', category: '友だち', name: 'みんそ', sub: '国際関係学部 2回生', doodleIdx: 30, unread: false, time: '昨日',
    messages: [
      { from: 'them', text: '明日の3限空きコマ、グループ学習室で課題しよ！', time: '昨日' },
    ],
  },
  {
    id: 'dm5', category: '公式・通知', name: '大学 教務・学事通知', sub: '学事公開情報の自動要約 · 大学公式認証待機中', doodleIdx: 9, unread: false, time: '昨日', officialTier: 'unverified_summary', officialRole: '教務課 / 学生部',
    messages: [
      { from: 'them', text: '【重要】2027年度春学期 履修登録確認・取消期間 5/1 17:00締切 のお知らせ。詳細は公式ポータルをご確認ください', time: '昨日' },
      { from: 'them', text: '【休講連絡】来週の「憲法Ⅰ」火曜2限・以学館1号 は学会出張のため休講となります。補講日は後日掲示', time: '本日 08:15' },
    ],
  },
];

const kinugasaDef = RITSUMEI_CAMPUSES[0];
const bkcDef = RITSUMEI_CAMPUSES[1];
const oicDef = RITSUMEI_CAMPUSES[2];

export const INITIAL_CAMPUS_DATA: Record<CampusName, CampusMapData> = {
  '衣笠': {
    campusCode: kinugasaDef.code,
    station: kinugasaDef.station,
    roadMain: kinugasaDef.roadMain,
    roadSub: kinugasaDef.roadSub,
    riverName: kinugasaDef.riverName,
    center: kinugasaDef.center,
    boundary: kinugasaDef.boundary,
    // Coarse zone bubbles ONLY (never exact room/building or meter distance)
    pins: [
      { id: 'mp1', threadId: 'dm1', name: 'はるか', sub: '法学部 3回生', doodleIdx: 26, lat: 35.0332, lng: 135.7232, zoneLabel: 'キャンパス外周 500m圏内' },
      { id: 'mp2', threadId: 'dm2', name: 'けんじ', sub: '経営学部 3回生', doodleIdx: 27, lat: 35.0308, lng: 135.7279, zoneLabel: 'キャンパス外周 500m圏内' },
      { id: 'mp3', threadId: 'dm4', name: 'みんそ', sub: '国際関係 2回生', doodleIdx: 30, lat: 35.0289, lng: 135.7219, zoneLabel: 'キャンパス外周 500m圏内' },
    ],
  },
  'BKC': {
    campusCode: bkcDef.code,
    station: bkcDef.station,
    roadMain: bkcDef.roadMain,
    roadSub: bkcDef.roadSub,
    riverName: bkcDef.riverName,
    center: bkcDef.center,
    boundary: bkcDef.boundary,
    pins: [
      { id: 'mp_bkc1', threadId: 'dm2', name: 'けんじ', sub: '情報理工 3回生', doodleIdx: 27, lat: 34.9834, lng: 135.9652, zoneLabel: 'キャンパス外周 500m圏内' },
      { id: 'mp_bkc2', threadId: 'dm4', name: 'みんそ', sub: '経済学部 2回生', doodleIdx: 30, lat: 34.9801, lng: 135.9608, zoneLabel: 'キャンパス外周 500m圏内' },
    ],
  },
  'OIC': {
    campusCode: oicDef.code,
    station: oicDef.station,
    roadMain: oicDef.roadMain,
    roadSub: oicDef.roadSub,
    riverName: oicDef.riverName,
    center: oicDef.center,
    boundary: oicDef.boundary,
    pins: [
      { id: 'mp_oic1', threadId: 'dm1', name: 'はるか', sub: '経営学部 3回生', doodleIdx: 26, lat: 34.8112, lng: 135.5625, zoneLabel: 'キャンパス外周 500m圏内' },
      { id: 'mp_oic2', threadId: 'dm4', name: 'みんそ', sub: '映像学部 2回生', doodleIdx: 30, lat: 34.8087, lng: 135.5594, zoneLabel: 'キャンパス外周 500m圏内' },
    ],
  },
};

export const INITIAL_KOMA_PROFILES: KomaProfile[] = [
  {
    id: 'kt1',
    name: 'あおい',
    ageOrYear: '20歳 · 3回生',
    sub: '文学部 · 3回生',
    gender: '女性',
    faculty: '文学部',
    yearNum: 3,
    showGender: true,
    showFaculty: true,
    showGrade: true,
    purposeBadge: 'ごはん・カフェ仲間',
    doodleIdx: 21,
    liked: false,
    receivedLike: 'super',
    receivedMessage: '空きコマが同じだったので気になりました！カフェのお話できたら嬉しいです',
    superLikedAt: '残り21時間',
    matched: false,
    idVerified: true,
    isTodayPick: true,
    commonCourses: ['憲法Ⅰ', '民法総則Ⅰ'],
    nowCampusSpot: '生協カフェ',
    nowSpotExpiresLabel: 'あと1時間40分',
    voiceIntroDurationSec: 12,
    icebreakerAnswer: 'テスト勉強：毎日コツコツ派',
    promotedToMap: false,
    footprintAt: '12分前',
    createdOrder: 3,
    freeMatch: ['火曜 2限', '木曜 3限'],
    konomiCards: ['カフェ巡り・珈琲', '写真・フィルムカメラ', '京都・街歩き散歩', '映画・深夜アニメ'],
    specs: {
      height: '160cm',
      birthplace: '兵庫県',
      bloodType: 'A型',
      mbti: 'INFJ',
      alcohol: 'ときどき飲む',
      smoking: '吸わない',
      holiday: '土日休み',
      replyPace: '1日に数回しっかり',
      meetPref: 'まずはカフェでお茶したい',
      bio: '文学部で日本近代文学を専攻しています。フィルムカメラと喫茶店が好きで、火曜2限・木曜3限の空きコマによく京都のカフェを巡っています。同世代の落ち着いた方とお話しできたら嬉しいです！',
    },
    photos: [
      { scene: 'matcha_film', caption: '白梅町の静かな喫茶店' },
      { scene: 'kyoto_walk', caption: '夕方17時の鴨川さんぽ' },
      { scene: 'library_desk', caption: '3限空きコマの読書時間' },
      { scene: 'campus_coffee', caption: 'お気に入りのドリップ珈琲' },
    ],
    qa: [
      { q: '空きコマの過ごし方', a: 'キャンパス近くの喫茶店でアイス抹茶ラテを飲みながら課題を片付けるのが好きです。' },
      { q: '最近ハマっていること', a: 'フィルム写真の現像と古着のロングスカート探しにハマっています。' },
      { q: '一緒にやってみたいこと', a: 'フィルムカメラを持って嵐山や北野天満宮周辺をゆっくり歩いてみたいです！' },
      { q: 'キャンパスでよくいる場所', a: '以学館のラウンジか図書館2階の静かな窓側席によくいます。' },
      { q: '休日の理想の過ごし方', a: '朝ゆっくり起きて、純喫茶でモーニングを食べてから古書店巡りをすること。' },
    ],
  },
  {
    id: 'kt2',
    name: 'そうた',
    ageOrYear: '19歳 · 2回生',
    sub: '映像学部 · 2回生',
    gender: '男性',
    faculty: '映像学部',
    yearNum: 2,
    showGender: true,
    showFaculty: true,
    showGrade: true,
    purposeBadge: '趣味・サークル仲間',
    doodleIdx: 29,
    liked: true,
    likeMessage: 'レコードの趣味合いそうです！',
    receivedLike: 'normal',
    matched: true,
    idVerified: true,
    commonCourses: ['憲法Ⅰ', '基礎演習ゼミ'],
    promotedToMap: false,
    footprintAt: '38分前',
    createdOrder: 4,
    freeMatch: ['水曜 3限'],
    konomiCards: ['インディーズ・邦ロック', '写真・フィルムカメラ', '古着・モノトーンコーデ', '映画・深夜アニメ'],
    specs: {
      height: '175cm',
      birthplace: '大阪府',
      bloodType: 'O型',
      mbti: 'ENFP',
      alcohol: '飲む',
      smoking: '吸わない',
      holiday: '不定期',
      replyPace: '早めに返信する派',
      meetPref: '仲良くなったらご飯へ',
      bio: '映像学部で自主映画と音楽MVを作っています。休日は下北や河原町でレコードや古着を探しています。空きコマに軽くコーヒー飲みながら話せる友だち・ご縁を探しています！',
    },
    photos: [
      { scene: 'vinyl_corner', caption: '週末のレコード整理' },
      { scene: 'evening_sky', caption: '授業終わりのキャンパス西側' },
      { scene: 'matcha_film', caption: '撮影帰りのカフェ休憩' },
    ],
    qa: [
      { q: '空きコマの過ごし方', a: 'ヘッドホンで新譜を聴きながら絵コンテやアイデアをノートにまとめています。' },
      { q: '最近ハマっていること', a: 'シティポップとジャズのレコード集め。おすすめの喫茶店も開拓中です。' },
      { q: '一緒にやってみたいこと', a: 'お互いのおすすめの映画を観て、帰り道に感想を語り合ってみたいです。' },
      { q: 'キャンパスでよくいる場所', a: '図書館の窓際席やスタジオ周辺にいることが多いです。' },
      { q: '休日の理想の過ごし方', a: '午後はレコードショップを巡って、夜はミニシアターでレイトショーを観ること。' },
    ],
  },
  {
    id: 'kt3',
    name: 'ななみ',
    ageOrYear: '20歳 · 3回生',
    sub: '法学部 · 3回生',
    gender: '女性',
    faculty: '法学部',
    yearNum: 3,
    showGender: true,
    showFaculty: true,
    showGrade: true,
    purposeBadge: 'テスト勉強仲間',
    doodleIdx: 32,
    liked: false,
    receivedLike: 'normal',
    matched: false,
    promotedToMap: false,
    footprintAt: '2時間前',
    createdOrder: 5,
    freeMatch: [],
    konomiCards: ['カフェ巡り・珈琲', '海外旅行・留学志向', '読書・ビジネス・法学', '京都・街歩き散歩'],
    specs: {
      height: '158cm',
      birthplace: '愛知県',
      bloodType: 'B型',
      mbti: 'ISFJ',
      alcohol: 'ほとんど飲まない',
      smoking: '吸わない',
      holiday: '土日休み',
      replyPace: 'マイペースにやりとり',
      meetPref: 'まずはメッセージで仲良くなりたい',
      bio: '来年秋からの交換留学に向けて英語と韓国語を勉強中です！同じ法学部の方とも他学部の友だちとも情報交換しながら楽しく過ごしたくて登録しました。パン屋巡りと美術館が好きです。',
    },
    photos: [
      { scene: 'campus_coffee', caption: 'ハンドドリップ練習中' },
      { scene: 'library_desk', caption: 'ゼミ発表の資料まとめ' },
      { scene: 'kyoto_walk', caption: '晴れた日の鴨川沿い' },
    ],
    qa: [
      { q: '空きコマの過ごし方', a: '語学アプリの単語復習か、図書館のグループ学習室で課題を進めています。' },
      { q: '最近ハマっていること', a: '京都の美味しいベーグルと塩パンのお店をマップにまとめること。' },
      { q: '一緒にやってみたいこと', a: '京都国立近代美術館やカフェ巡り、英語の勉強会などもご一緒したいです！' },
      { q: 'キャンパスでよくいる場所', a: '存心館の地下食堂や、西側のベンチによく座っています。' },
      { q: '休日の理想の過ごし方', a: '午前中にパンを買って、公園や川沿いでゆっくり読書する休日。' },
    ],
  },
  {
    id: 'kt4',
    name: 'れん',
    ageOrYear: '21歳 · 4回生',
    sub: '理工学部 · 4回生',
    gender: '男性',
    faculty: '理工学部',
    yearNum: 4,
    showGender: true,
    showFaculty: true,
    showGrade: true,
    purposeBadge: '空きコマ雑談',
    doodleIdx: 34,
    liked: false,
    promotedToMap: false,
    footprintAt: '5分前',
    createdOrder: 2,
    freeMatch: ['金曜 1限'],
    konomiCards: ['ラーメン・学食開拓', '筋トレ・スポーツ観戦', 'ゲーム・ボドゲ'],
    specs: {
      height: '180cm',
      birthplace: '東京都',
      bloodType: 'B型',
      mbti: 'ISTP',
      alcohol: 'ときどき飲む',
      smoking: '電子タバコ中心',
      holiday: 'シフト制',
      replyPace: '即レス派',
      meetPref: '学食やラーメン開拓から気軽に！',
      bio: '理工学部で研究室通いをしながら、週末はジムと美味しいラーメン屋巡りをしています。同性の飯友だちも、気軽に話せるご縁もどちらも大歓迎です！よろしくお願いします。',
    },
    photos: [
      { scene: 'campus_coffee', caption: '実験合間の珈琲タイム' },
      { scene: 'evening_sky', caption: '夕方のランニングコース' },
    ],
    qa: [
      { q: '空きコマの過ごし方', a: '研究室でブラックコーヒーを淹れて論文読みつつ、たまに学食で早飯しています。' },
      { q: '最近ハマっていること', a: '京都一乗寺のラーメン全制覇と、週3の筋トレルーティン。' },
      { q: '一緒にやってみたいこと', a: 'おすすめのラーメン屋を開拓したり、気軽にボドゲカフェで遊んでみたいです。' },
      { q: 'キャンパスでよくいる場所', a: '理工系棟のラウンジか、生協コンビニ周辺によくいます。' },
      { q: '休日の理想の過ごし方', a: '朝ジムに行って、昼にがっつり食べて夕方から映画やゲームでのんびり過ごすこと。' },
    ],
  },
  {
    id: 'kt5',
    name: 'ひなた',
    ageOrYear: '19歳 · 2回生',
    sub: '経済学部 · 2回生',
    gender: '女性',
    faculty: '経済学部',
    yearNum: 2,
    showGender: false,
    showFaculty: true,
    showGrade: true,
    purposeBadge: '恋活・マッチング',
    doodleIdx: 25,
    liked: false,
    promotedToMap: false,
    footprintAt: '24分前',
    createdOrder: 1,
    freeMatch: ['木曜 2限'],
    konomiCards: ['カフェ巡り・珈琲', '海外旅行・留学志向', '映画・深夜アニメ', 'スイーツ・抹茶・純喫茶'],
    specs: {
      height: '162cm',
      birthplace: '福岡県',
      bloodType: 'AB型',
      mbti: 'ENFJ',
      alcohol: '飲まない',
      smoking: '吸わない',
      holiday: '授業・ゼミ次第',
      replyPace: '早めに返信する派',
      meetPref: '休日に抹茶カフェ巡りできたら嬉しいです',
      bio: '福岡から進学してきました！カフェバイトをしながら経済の勉強と映画鑑賞を楽しんでいます。気の合う友だちとゆっくりお茶できる関係になれたら嬉しいです。',
    },
    photos: [
      { scene: 'matcha_film', caption: 'お気に入りの抹茶プリン' },
      { scene: 'library_desk', caption: '英語課題の勉強中' },
    ],
    qa: [
      { q: '空きコマの過ごし方', a: '生協カフェで抹茶ラテを買って、お友達と話したりTOEICの勉強をしています。' },
      { q: '最近ハマっていること', a: '宇治や河原町の新しい抹茶スイーツ専門店を巡ること。' },
      { q: '一緒にやってみたいこと', a: '季節限定のパフェを食べに行ったり、鴨川沿いでピクニックしてみたいです！' },
      { q: 'キャンパスでよくいる場所', a: '明学館周辺や芝生エリアによくいます。' },
      { q: '休日の理想の過ごし方', a: 'お天気の良い日に京都や大阪へお出かけして、美味しいスイーツを食べること。' },
    ],
  },
];

export const INITIAL_KOMA_THREADS: KomaThread[] = [
  {
    id: 'kth1', profileId: 'kt2', name: 'そうた', sub: '映像学部 · 2回生', doodleIdx: 29, unread: true, time: '5分前',
    messages: [
      { id: 'km1', from: 'them', type: 'text', text: '写真いいねありがとうございます！水曜3限空きコマ同じですね', time: '12:10' },
      { id: 'km2', from: 'them', type: 'onetime', scene: 'vinyl_corner', label: '1回表示の写真 · 10秒', opened: false, time: '12:11' },
    ],
  },
];

export const INITIAL_CAMPUS_CROWD: CampusCrowdSpot[] = [
  { id: 'cr1', name: '中央図書館', category: '図書館', level: '普通', votes: 14 },
  { id: 'cr2', name: '第一食堂', category: '学食', level: '混雑', votes: 29 },
  { id: 'cr3', name: '生協カフェ', category: 'カフェ', level: '余裕', votes: 8 },
];

export const INITIAL_MINI_GATHERS: MiniGatherCard[] = [
  {
    id: 'mg1',
    campus: '衣笠',
    authorName: 'はるか',
    doodleIdx: 26,
    spot: '生協・購買前カフェ',
    title: '今日3限空きコマ · 珈琲飲みながら課題しよ · あと45分',
    remainingMin: 45,
    spotsLeft: 2,
    joined: false,
  },
];

// Development-only demo seed toggle:
// Production builds default to FALSE so fake demo posts/profiles/DMs never leak to real users.
export const IS_DEMO_SEED_ENABLED: boolean =
  process.env.NEXT_PUBLIC_ENABLE_DEMO_SEED === 'true' ||
  (process.env.NODE_ENV !== 'production' && process.env.NEXT_PUBLIC_ENABLE_DEMO_SEED !== 'false');

export function getInitialDemoPosts(): PostItem[] {
  return IS_DEMO_SEED_ENABLED ? INITIAL_POSTS : [];
}

export function getInitialDemoFriendNotes(): FriendNote[] {
  return IS_DEMO_SEED_ENABLED ? INITIAL_FRIEND_NOTES : [];
}

export function getInitialDemoDmThreads(): DmThread[] {
  return IS_DEMO_SEED_ENABLED ? INITIAL_DM_THREADS : [];
}

export function getInitialDemoKomaProfiles(): KomaProfile[] {
  return IS_DEMO_SEED_ENABLED ? INITIAL_KOMA_PROFILES : [];
}

export function getInitialDemoKomaThreads(): KomaThread[] {
  return IS_DEMO_SEED_ENABLED ? INITIAL_KOMA_THREADS : [];
}

export function getInitialDemoPlans(): Record<PlanCode, TimetableCourse[]> {
  return IS_DEMO_SEED_ENABLED ? INITIAL_PLANS : { A: [], B: [], C: [], D: [] };
}
