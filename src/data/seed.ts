import { RITSUMEI_CAMPUSES } from '@/data/universities';
import type {
  AppNotificationItem,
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
  { id: 'b10', name: 'カフェ巡り部', minor: true, fav: false },
];

export const INITIAL_NOTICES: NoticeItem[] = [
  {
    id: 'n1',
    important: true,
    tag: '交通情報',
    title: '通学路線のダイヤ乱れ（約15分遅れ）',
    time: '08:25',
    detail:
      '信号確認の影響で約15分の遅れが出ています。1限に間に合わない場合は遅延証明書を学内ポータルから提出してください。',
  },
  {
    id: 'n2',
    important: false,
    tag: '大学公式',
    title: '春学期 履修登録の確認・修正期間について',
    time: '本日',
    detail:
      'Web履修システムで登録科目の確認・修正ができます。CAP上限を超えていないかあわせて確認してください。',
  },
  {
    id: 'n3',
    important: false,
    tag: '履修中',
    title: '憲法Ⅰ 第4回レジュメが公開されました',
    time: '昨日',
    detail:
      '来週火曜2限「憲法Ⅰ」（1号館101）の配布資料がポータルにアップロードされています。',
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
    title: '憲法Ⅰ、第3回のレジュメ印刷し忘れた…',
    body: '1号館のコピー機めっちゃ並んでて間に合わなかった。\n第3回って判例どれメインでした？',
    likes: 38,
    liked: false,
    reports: 0,
    reportedByMe: false,
    blinded: false,
    hidden: false,
    comments: [
      { id: 'c1', author: '匿名1', authorRankBadge: 'Lv.10 留年', anonNum: 1, text: 'マクリーン事件と薬事法違憲判決の2つだったはず', time: '8分前', upvotes: 6, downvotes: 0 },
      { id: 'c2', author: '匿名2', authorRankBadge: 'Lv.8 3回生', anonNum: 2, text: 'ポータルにPDFまだ上がってるから昼休みに刷れるよ', time: '3分前', upvotes: 4, downvotes: 0 },
      { id: 'c2b', author: '主', authorRankBadge: 'Lv.13 助教', isOp: true, text: '助かる！昼休みに確認する', time: '2分前', upvotes: 2, downvotes: 0 },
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
    title: '昼休み12:15に並ばず入れるところある？',
    body: '食堂が混みすぎてて3限ギリギリになることが多い…。\n正門・西門あたりで回転早い店あったら教えてほしいです。',
    likes: 54,
    liked: true,
    reports: 1,
    reportedByMe: false,
    blinded: false,
    hidden: false,
    comments: [
      { id: 'c3', author: '匿名1', authorRankBadge: 'Lv.9 4回生', anonNum: 1, text: '西門出てすぐの定食屋、12:20過ぎると割とすぐ入れる', time: '19分前' },
    ],
  },
  {
    id: 'p3',
    board: 'サークル・部活',
    author: '匿名',
    authorRankBadge: 'Lv.7 2回生',
    anon: true,
    time: '51分前',
    createdMinutesAgo: 51,
    title: '新歓のあとでも入れるゆるめの軽音・バンドサークル知りたい',
    body: '5月に入ってからでも見学行けるところありますか？楽器はベース少しだけ触ってました。',
    likes: 16,
    liked: false,
    reports: 0,
    reportedByMe: false,
    blinded: false,
    hidden: false,
    comments: [
      { id: 'c4', author: '匿名1', authorRankBadge: 'Lv.8 3回生', anonNum: 1, text: '学生会館B1のブースはいつでも見学OKのとこ多いですよ', time: '14分前' },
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
    title: '民法総則 中間レポートの出題傾向メモ',
    body: '毎年だいたい意思表示（93〜96条）の事例が1問出る。\n百選の該当判例とレジュメの定義を押さえておけば大崩れしないはず。',
    likes: 91,
    liked: false,
    reports: 0,
    reportedByMe: false,
    blinded: false,
    hidden: false,
    comments: [
      { id: 'c5', author: '匿名1', authorRankBadge: 'Lv.7 2回生', anonNum: 1, text: 'ちょうど範囲迷ってたから助かります', time: '1時間前' },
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
    title: '区役所の国保・減免手続きで必要なものメモ',
    body: '学生証・在留カード・パスポートの3点があればOK。午前中は結構待つので14時台が空いてました。',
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
    body: '正門または図書館前で手渡し希望です。\nコメントかDMください。',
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
    title: '1号館1Fロッカー横に白いAirPodsケース落ちていました',
    body: '落とし物BOX・総務窓口に届けてあります。心当たりのある方は確認してみてください。',
    likes: 72,
    liked: false,
    reports: 0,
    reportedByMe: false,
    blinded: false,
    hidden: false,
    comments: [
      { id: 'c10', author: '匿名1', authorRankBadge: 'Lv.7 2回生', anonNum: 1, text: '優しい！落とし主に届きますように🙏', time: '11分前', upvotes: 5, downvotes: 0 },
    ],
  },
  {
    id: 'p11',
    board: '法学部・院試',
    author: '匿名',
    authorRankBadge: 'Lv.13 助教',
    anon: true,
    time: '1時間前',
    createdMinutesAgo: 62,
    title: '行政法の判例整理、どの演習書が一番回しやすいですか？',
    body: '法学部3回生です。定期試験と公務員対策を兼ねて1冊仕上げたいのですが、おすすめあれば教えてください。',
    likes: 31,
    liked: false,
    reports: 0,
    reportedByMe: false,
    blinded: false,
    hidden: false,
    comments: [
      { id: 'c11a', author: '匿名1', authorRankBadge: 'Lv.11 院生', anonNum: 1, text: '基礎固めなら『行政法ガール』→演習は『事例研究行政法』が鉄板です！', time: '44分前', upvotes: 8, downvotes: 0 },
      { id: 'c11b', author: '主', authorRankBadge: 'Lv.13 助教', isOp: true, text: 'ありがとうございます！生協で中身見てみます！', time: '29分前', upvotes: 2, downvotes: 0 },
    ],
  },
  {
    id: 'p12',
    board: 'カフェ巡り部',
    author: '匿名',
    authorRankBadge: 'Lv.8 3回生',
    anon: true,
    time: '27分前',
    createdMinutesAgo: 27,
    title: '衣笠・北野エリアでWi-Fi＆コンセントありの作業カフェまとめたい',
    body: '空きコマ90分でパソコン作業できる穴場カフェあったらぜひコメントで教えてください☕',
    likes: 44,
    liked: true,
    reports: 0,
    reportedByMe: false,
    blinded: false,
    hidden: false,
    comments: [
      { id: 'c12a', author: '匿名1', authorRankBadge: 'Lv.9 4回生', anonNum: 1, text: '西大路沿いのロースタリー2階、静かで電源もあって最高です', time: '19分前', upvotes: 6, downvotes: 0 },
      { id: 'c12b', author: '匿名2', authorRankBadge: 'Lv.7 2回生', anonNum: 2, text: '生協カフェの奥テーブルも朝〜2限は穴場ですよ〜', time: '9分前', upvotes: 4, downvotes: 0 },
    ],
  },
  {
    id: 'p13',
    board: '何でも板',
    author: '匿名',
    authorRankBadge: 'Lv.7 2回生',
    anon: true,
    time: '8分前',
    createdMinutesAgo: 8,
    title: '今日の第一食堂の日替わり定食、当たりすぎない？',
    body: '唐揚げタルタル＋小鉢2つでワンコイン以下はコスパ最強すぎる。12:15前は少し並んでたけど回転早かったです！',
    likes: 35,
    liked: false,
    reports: 0,
    reportedByMe: false,
    blinded: false,
    hidden: false,
    comments: [
      { id: 'c13a', author: '匿名1', authorRankBadge: 'Lv.6 新入生', anonNum: 1, text: '3限前に急いで行ってきます🔥', time: '4分前', upvotes: 3, downvotes: 0 },
      { id: 'c13b', author: '匿名2', authorRankBadge: 'Lv.9 4回生', anonNum: 2, text: '12:25過ぎると日替わり売り切れやすいので、12:05着だと揚げたてで一番確実ですよ！小鉢はひじきか冷奴がおすすめ。', time: '6分前', upvotes: 14, downvotes: 1 },
      { id: 'c13c', author: '匿名3', authorRankBadge: 'Lv.7 2回生', anonNum: 3, text: 'ミニうどんと合わせると午後も眠くならずちょうど良かったです！', time: '2分前', upvotes: 2, downvotes: 0 },
    ],
  },
  {
    id: 'p14',
    board: '履修・過去問',
    author: '匿名',
    authorRankBadge: 'Lv.10 留年',
    anon: true,
    time: '3時間前',
    createdMinutesAgo: 195,
    title: 'データサイエンス入門（鈴木先生）のCBT対策まとめ',
    body: '毎週のオンデマンド小テストから約7割そのまま出題されます。標準偏差と相関係数の計算だけ電卓なしでできるようにしておくと安心。',
    likes: 88,
    liked: false,
    reports: 0,
    reportedByMe: false,
    blinded: false,
    hidden: false,
    comments: [
      { id: 'c14a', author: '匿名1', authorRankBadge: 'Lv.7 2回生', anonNum: 1, text: '保存しました！神情報ありがとうございます', time: '2時間前', upvotes: 9, downvotes: 0 },
    ],
  },
  {
    id: 'p15',
    board: 'フリマ・譲ります',
    author: '匿名',
    authorRankBadge: 'Lv.9 4回生',
    anon: true,
    time: '1時間前',
    createdMinutesAgo: 75,
    title: 'TOEIC公式問題集10・音声DL未使用・1,500円で譲ります',
    body: 'カバーに少しスレありますが中身は書き込みなしです。生協前か図書館1Fで手渡しできます！',
    likes: 21,
    liked: false,
    reports: 0,
    reportedByMe: false,
    blinded: false,
    hidden: false,
    fleaStatus: '募集中',
    fleaSpot: '図書館前',
    comments: [],
  },
  {
    id: 'p16',
    board: 'サークル・部活',
    author: '匿名',
    authorRankBadge: 'Lv.8 3回生',
    anon: true,
    time: '2時間前',
    createdMinutesAgo: 135,
    title: 'ボドゲ＆マーダーミステリー同好会、今週金曜17時から体験会やります！',
    body: '1〜4回生・1人参加大歓迎です。カタン・コードネーム・軽めマダミスやる予定なので気軽にどうぞ🎲',
    likes: 28,
    liked: false,
    reports: 0,
    reportedByMe: false,
    blinded: false,
    hidden: false,
    comments: [
      { id: 'c16a', author: '匿名1', authorRankBadge: 'Lv.6 新入生', anonNum: 1, text: '初心者でも大丈夫ですか？1人で行ってみたいです！', time: '1時間前', upvotes: 3, downvotes: 0 },
      { id: 'c16b', author: '主', authorRankBadge: 'Lv.8 3回生', isOp: true, text: 'もちろん大歓迎です！ルール説明からやるのでぜひ来てください〜', time: '48分前', upvotes: 4, downvotes: 0 },
    ],
  },
];

export const INITIAL_PLANS: Record<PlanCode, TimetableCourse[]> = {
  A: [
    {
      id: 't1', day: 0, period: 2, name: '民法総則Ⅰ', room: '1号館 202', prof: '佐藤 健一',
      credits: 2, colorIdx: 0, grade: 'A+', category: '専門必修', courseCode: 'LAW1010', absences: 1, examInfo: '筆記試験 · 六法持込可',
      reviews: ['出席はリアクションペーパー形式。過去問通り事例問題が出題。', 'レジュメの太字部分を覚えれば単位は安定。'],
    },
    {
      id: 't2', day: 1, period: 2, name: '憲法Ⅰ', room: '1号館 101', prof: '高橋 誠',
      credits: 2, colorIdx: 3, grade: 'A', category: '専門必修', courseCode: 'LAW1020', absences: 2, examInfo: '論述試験',
      reviews: ['判例百選の結論と理由付けを簡潔に書くと高評価。'],
    },
    {
      id: 't3', day: 1, period: 3, name: 'Academic English', room: '2号館 204', prof: 'M. Miller',
      credits: 2, colorIdx: 1, grade: 'A+', category: '外国語', courseCode: 'ENG1011', absences: 0, examInfo: '最終週プレゼン発表',
      reviews: ['ペアワーク中心で雰囲気◎。4回欠席で即アウトなので注意。'],
    },
    {
      id: 't4', day: 2, period: 3, name: '基礎演習ゼミ', room: '3号館 301', prof: '中村 裕子',
      credits: 2, colorIdx: 4, grade: 'A+', category: '専門必修', courseCode: 'SEM1001', absences: 0, examInfo: '期末レポート 3,000字',
      reviews: ['少人数で先輩とも仲良くなれる必修ゼミ。'],
    },
    {
      id: 't5', day: 3, period: 2, name: 'データサイエンス入門', room: '情報棟 402', prof: '鈴木 翔太',
      credits: 2, colorIdx: 2, grade: 'A', category: '教養', courseCode: 'DAT1005', absences: 3, examInfo: 'CBT選択式',
      reviews: ['オンデマンド小テストを毎週忘れずに解けばA+狙える。'],
    },
    {
      id: 't6', day: 4, period: 3, name: '日本経済史', room: '2号館 305', prof: '山本 隆',
      credits: 2, colorIdx: 6, grade: 'B', category: '専門選択', courseCode: 'ECN2010', absences: 1, examInfo: '筆記試験 · 持込不可',
      reviews: ['板書量が多いのでノート共有がおすすめ。'],
    },
  ],
  B: [
    {
      id: 'tb1', day: 0, period: 1, name: '情報社会論', room: '1号館 303', prof: '伊藤 博文',
      credits: 2, colorIdx: 3, grade: 'A', category: '教養', absences: 0, examInfo: 'Webレポート提出',
      reviews: ['1限だがテストなしで人気が高い。'],
    },
    {
      id: 'tb2', day: 1, period: 2, name: '憲法Ⅰ', room: '1号館 101', prof: '高橋 誠',
      credits: 2, colorIdx: 0, grade: 'A', category: '専門必修', absences: 0, examInfo: '論述試験',
      reviews: ['判例百選の結論と理由付けが重要。'],
    },
    {
      id: 'tb3', day: 2, period: 3, name: '基礎演習ゼミ', room: '3号館 301', prof: '中村 裕子',
      credits: 2, colorIdx: 4, grade: 'A+', category: '専門必修', absences: 0, examInfo: '期末レポート 3,000字',
      reviews: ['必修ゼミ。'],
    },
    {
      id: 'tb4', day: 3, period: 4, name: '心理学概論', room: '4号館 201', prof: '小林 美咲',
      credits: 2, colorIdx: 1, grade: 'A+', category: '自由', absences: 0, examInfo: '期末マークシート',
      reviews: ['配布プリント中心に出題される。'],
    },
  ],
  C: [
    {
      id: 'tc1', day: 1, period: 3, name: 'メディア文化論', room: '2号館 102', prof: '渡辺 直樹',
      credits: 2, colorIdx: 5, grade: 'A+', category: '教養', absences: 0, examInfo: '期末エッセイ提出',
      reviews: ['映像・SNS分析が面白く出席点比率が高い。'],
    },
    {
      id: 'tc2', day: 3, period: 2, name: '国際関係入門', room: '3号館 401', prof: '加藤 玲奈',
      credits: 2, colorIdx: 6, grade: 'A', category: '専門選択', absences: 0, examInfo: '記述試験 · レジュメ持込可',
      reviews: ['レジュメ持ち込み可なので準備しやすい。'],
    },
  ],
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
  { id: 'fn5', threadId: 'dm6', name: 'ゆい', doodleIdx: 23, text: '図書館2F窓側でレポート中', remaining: 24, unread: true, friendsOnly: true },
  { id: 'fn6', threadId: 'dm7', name: 'たくみ', doodleIdx: 14, text: 'データサイエンス誰か教えて', remaining: 18, unread: false, friendsOnly: true },
  { id: 'fn7', threadId: 'dm8', name: 'ボドゲ部', doodleIdx: 12, text: '金曜17時〜体験会メンバー募集中', remaining: 52, unread: true, friendsOnly: false },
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
    id: 'dm3', category: 'サークル', name: '写真同好会', sub: '公認サークル · 42名', doodleIdx: 4, unread: false, time: '1時間前', officialTier: 'club_certified', officialRole: '公認サークル',
    messages: [
      { from: 'them', text: '今週末のフォトウォーク、集合は9:30駅改札前です！', time: '11:05' },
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
    id: 'dm6', category: '友だち', name: 'ゆい', sub: '法学部 3回生', doodleIdx: 23, unread: true, time: '28分前',
    messages: [
      { from: 'them', text: '民法総則の六法、2026年版もう買った？', time: '11:48' },
      { from: 'them', text: 'もし図書館いるならあとで10分だけ情報交換しよ〜', time: '11:50' },
    ],
  },
  {
    id: 'dm7', category: '友だち', name: 'たくみ', sub: '情報理工学部 2回生', doodleIdx: 14, unread: false, time: '3時間前',
    messages: [
      { from: 'me', text: 'データサイエンスの第3回小テストもう解いた？', time: '09:20' },
      { from: 'them', text: 'さっき終わった！最後の標準偏差の問題だけ引っかけあったよ', time: '09:34' },
    ],
  },
  {
    id: 'dm8', category: 'サークル', name: 'ボドゲ＆推理同好会', sub: '学内サークル · 26名', doodleIdx: 12, unread: true, time: '42分前', officialTier: 'club_certified', officialRole: '学内サークル',
    messages: [
      { from: 'them', text: '今週金曜17時から学生会館204で体験会やります！参加できそうな人スタンプください🎲', time: '11:36' },
    ],
  },
  {
    id: 'dm5', category: '公式・通知', name: '学事・休講お知らせ', sub: '公開シラバス・学事情報のまとめ', doodleIdx: 9, unread: false, time: '昨日', officialTier: 'unverified_summary', officialRole: '学事情報まとめ',
    messages: [
      { from: 'them', text: '春学期の履修登録確認・修正期間が始まっています。詳細は大学ポータルをご確認ください。', time: '昨日' },
      { from: 'them', text: '来週火曜2限「憲法Ⅰ」（1号館101）は休講予定です。補講日は後日お知らせします。', time: '本日 08:15' },
    ],
  },
];

const kinugasaDef = RITSUMEI_CAMPUSES[0];
const bkcDef = RITSUMEI_CAMPUSES[1];
const oicDef = RITSUMEI_CAMPUSES[2];
const suzakuDef = RITSUMEI_CAMPUSES[3];

export const INITIAL_CAMPUS_DATA: Record<CampusName, CampusMapData> = {
  '衣笠': {
    campusCode: kinugasaDef.code,
    station: kinugasaDef.station,
    nearbyStations: kinugasaDef.nearbyStations,
    railLines: kinugasaDef.railLines,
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
      { id: 'mp4', threadId: 'dm6', name: 'ゆい', sub: '法学部 3回生', doodleIdx: 23, lat: 35.0319, lng: 135.7251, zoneLabel: 'キャンパス外周 500m圏内' },
      { id: 'mp5', threadId: 'dm7', name: 'たくみ', sub: '情報理工 2回生', doodleIdx: 14, lat: 35.0297, lng: 135.7263, zoneLabel: 'キャンパス外周 500m圏内' },
    ],
  },
  'BKC': {
    campusCode: bkcDef.code,
    station: bkcDef.station,
    nearbyStations: bkcDef.nearbyStations,
    railLines: bkcDef.railLines,
    roadMain: bkcDef.roadMain,
    roadSub: bkcDef.roadSub,
    riverName: bkcDef.riverName,
    center: bkcDef.center,
    boundary: bkcDef.boundary,
    pins: [
      { id: 'mp_bkc1', threadId: 'dm2', name: 'けんじ', sub: '情報理工 3回生', doodleIdx: 27, lat: 34.9834, lng: 135.9652, zoneLabel: 'キャンパス外周 500m圏内' },
      { id: 'mp_bkc2', threadId: 'dm4', name: 'みんそ', sub: '経済学部 2回生', doodleIdx: 30, lat: 34.9801, lng: 135.9608, zoneLabel: 'キャンパス外周 500m圏内' },
      { id: 'mp_bkc3', threadId: 'dm7', name: 'たくみ', sub: '情報理工 2回生', doodleIdx: 14, lat: 34.9821, lng: 135.9628, zoneLabel: 'キャンパス外周 500m圏内' },
    ],
  },
  'OIC': {
    campusCode: oicDef.code,
    station: oicDef.station,
    nearbyStations: oicDef.nearbyStations,
    railLines: oicDef.railLines,
    roadMain: oicDef.roadMain,
    roadSub: oicDef.roadSub,
    riverName: oicDef.riverName,
    center: oicDef.center,
    boundary: oicDef.boundary,
    pins: [
      { id: 'mp_oic1', threadId: 'dm1', name: 'はるか', sub: '経営学部 3回生', doodleIdx: 26, lat: 34.8112, lng: 135.5625, zoneLabel: 'キャンパス外周 500m圏内' },
      { id: 'mp_oic2', threadId: 'dm4', name: 'みんそ', sub: '映像学部 2回生', doodleIdx: 30, lat: 34.8087, lng: 135.5594, zoneLabel: 'キャンパス外周 500m圏内' },
      { id: 'mp_oic3', threadId: 'dm6', name: 'ゆい', sub: '政策科学 3回生', doodleIdx: 23, lat: 34.8099, lng: 135.5612, zoneLabel: 'キャンパス外周 500m圏内' },
    ],
  },
  ...(suzakuDef
    ? {
        '朱雀': {
          campusCode: suzakuDef.code,
          station: suzakuDef.station,
          nearbyStations: suzakuDef.nearbyStations,
          railLines: suzakuDef.railLines,
          roadMain: suzakuDef.roadMain,
          roadSub: suzakuDef.roadSub,
          riverName: suzakuDef.riverName,
          center: suzakuDef.center,
          boundary: suzakuDef.boundary,
          pins: [
            { id: 'mp_szk1', threadId: 'dm6', name: 'ゆい', sub: '法科大学院', doodleIdx: 23, lat: suzakuDef.center[0] + 0.0008, lng: suzakuDef.center[1] - 0.0009, zoneLabel: 'キャンパス外周 500m圏内' },
          ],
        },
      }
    : {}),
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
    voiceIntroDurationSec: 12,
    promotedToMap: false,
    footprintAt: '12分前',
    createdOrder: 3,
    freeMatch: ['火曜 2限', '木曜 3限'],
    konomiCards: ['カフェ巡り・珈琲', '写真・フィルムカメラ', '街歩き・路地裏散歩', '映画・深夜アニメ'],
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
      bio: '文学部3回生。火曜2限と木曜3限がよく空いてるので、近くの喫茶店とかで話せたら嬉しいです。',
    },
    photos: [
      { scene: 'matcha_film', caption: '白梅町の喫茶店' },
      { scene: 'kyoto_walk', caption: '夕方の鴨川' },
      { scene: 'library_desk', caption: '3限前の図書館' },
      { scene: 'campus_coffee', caption: 'ドリップ珈琲' },
    ],
    qa: [
      { q: '空きコマの過ごし方', a: '近くのカフェか図書館2階の静かな席で課題片付けてます。' },
      { q: '最近ハマっていること', a: 'フィルム現像と古本屋めぐり。' },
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
      bio: '映像2回生。水曜3限空き。邦ロックとレコード、たまにミニシアター行きます。気軽に話しましょ〜',
    },
    photos: [
      { scene: 'vinyl_corner', caption: 'レコード整理' },
      { scene: 'evening_sky', caption: '授業終わり' },
      { scene: 'matcha_film', caption: '撮影帰り' },
    ],
    qa: [
      { q: '空きコマの過ごし方', a: '音楽聴きながら絵コンテ描いたり、適当に寝てます。' },
      { q: '一緒にやってみたいこと', a: 'おすすめ映画の感想戦とかしたいです。' },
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
    konomiCards: ['カフェ巡り・珈琲', '海外旅行・留学志向', '読書・ビジネス・法学', '街歩き・路地裏散歩'],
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
      bio: '来年秋の留学に向けて英語勉強中。法学部の人とも他学部の人とも情報交換したいです！パン屋めぐり好き。',
    },
    photos: [
      { scene: 'campus_coffee', caption: 'ハンドドリップ研究中です' },
      { scene: 'library_desk', caption: 'ゼミ資料まとめ' },
      { scene: 'kyoto_walk', caption: '鴨川沿い' },
    ],
    qa: [
      { q: '最近ハマっていること', a: 'おいしいベーグル屋さんの開拓。' },
      { q: 'キャンパスでよくいる場所', a: '中央食堂のテラスか図書館のグループ学習室。' },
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
      bio: '理工4回生、研究室の合間にジムと一乗寺ラーメン開拓してます。飯友でもボドゲでも気軽にぜひ。',
    },
    photos: [
      { scene: 'campus_coffee', caption: '実験合間のコーヒー' },
      { scene: 'evening_sky', caption: '夕方ランニング' },
    ],
    qa: [
      { q: '最近ハマっていること', a: '一乗寺のラーメン制覇と週3ジム。' },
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
    purposeBadge: 'ゼミ・研究仲間',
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
      meetPref: '空きコマにお茶できる人だと嬉しいです',
      bio: '福岡出身、経済2回生です。カフェバイトしながらTOEIC勉強中。抹茶スイーツと映画好きです。',
    },
    photos: [
      { scene: 'matcha_film', caption: '抹茶プリン' },
      { scene: 'library_desk', caption: 'TOEIC勉強中' },
    ],
    qa: [
      { q: '空きコマの過ごし方', a: '生協カフェで抹茶ラテ飲みながら課題してます。' },
      { q: 'キャンパスでよくいる場所', a: '明学館あたりか芝生ベンチにいます。' },
    ],
  },
  {
    id: 'kt6',
    name: 'たいち',
    ageOrYear: '19歳 · 2回生',
    sub: '経営学部 · 2回生',
    gender: '男性',
    faculty: '経営学部',
    yearNum: 2,
    showGender: true,
    showFaculty: true,
    showGrade: true,
    purposeBadge: '趣味・サークル仲間',
    doodleIdx: 4,
    liked: false,
    receivedLike: 'normal',
    receivedMessage: '金曜放課後のアコースティック練習会、見学だけでもぜひ！',
    superLikedAt: '残り14時間',
    matched: false,
    idVerified: true,
    commonCourses: ['日本経済史'],
    promotedToMap: false,
    footprintAt: '19分前',
    createdOrder: 6,
    freeMatch: ['金曜 4限', '水曜 3限'],
    konomiCards: ['インディーズ・邦ロック', 'カフェ巡り・珈琲', '筋トレ・スポーツ観戦'],
    specs: {
      height: '173cm',
      birthplace: '京都府',
      bloodType: 'O型',
      mbti: 'ESFP',
      alcohol: 'ときどき飲む',
      smoking: '吸わない',
      holiday: '土日休み',
      replyPace: '即レス派',
      meetPref: 'まずは学食かカフェでお話ししたい',
      bio: '経営2回生、軽音とゆるランやってます！授業の相談でもお昼でも気軽に声かけてください〜',
    },
    photos: [
      { scene: 'campus_coffee', caption: '学生会館B1スタジオ' },
      { scene: 'matcha_film', caption: '練習前のアイスコーヒー' },
    ],
    qa: [
      { q: '最近ハマっていること', a: 'アコギの弾き語りと鴨川ラン。' },
    ],
  },
  {
    id: 'kt7',
    name: 'みお',
    ageOrYear: '20歳 · 3回生',
    sub: '国際関係学部 · 3回生',
    gender: '女性',
    faculty: '国際関係学部',
    yearNum: 3,
    showGender: true,
    showFaculty: true,
    showGrade: true,
    purposeBadge: '空きコマ雑談',
    doodleIdx: 18,
    liked: true,
    likeMessage: '英語ディベートの話聞いてみたいです！',
    receivedLike: 'normal',
    matched: true,
    idVerified: true,
    isTodayPick: true,
    commonCourses: ['Academic English'],
    promotedToMap: false,
    footprintAt: '9分前',
    createdOrder: 7,
    freeMatch: ['月曜 3限', '木曜 3限'],
    konomiCards: ['海外旅行・留学志向', 'カフェ巡り・珈琲', '読書・ビジネス・法学'],
    specs: {
      height: '163cm',
      birthplace: '神奈川県',
      bloodType: 'A型',
      mbti: 'ENTJ',
      alcohol: 'ときどき飲む',
      smoking: '吸わない',
      holiday: '土日休み',
      replyPace: '早めに返信する派',
      meetPref: '空きコマにカフェで雑談したい',
      bio: '国関3回生です！TOEICや交換留学の準備、28卒の就活情報など話せる仲間を探しています。',
    },
    photos: [
      { scene: 'evening_sky', caption: '5限後の時計台' },
      { scene: 'library_desk', caption: 'IELTS対策ノート' },
    ],
    qa: [
      { q: '空きコマの過ごし方', a: 'ラウンジで英字ニュース読んだりカフェ行ったりしてます。' },
    ],
  },
  {
    id: 'kt8',
    name: 'だいき',
    ageOrYear: '21歳 · 3回生',
    sub: '政策科学部 · 3回生',
    gender: '男性',
    faculty: '政策科学部',
    yearNum: 3,
    showGender: true,
    showFaculty: true,
    showGrade: true,
    purposeBadge: 'ゼミ・研究仲間',
    doodleIdx: 15,
    liked: false,
    receivedLike: 'super',
    receivedMessage: '28卒向けのES添削・GD練習会メンバー探してます！興味あればぜひ',
    superLikedAt: '残り18時間',
    matched: false,
    idVerified: true,
    commonCourses: ['データサイエンス入門'],
    promotedToMap: false,
    footprintAt: '45分前',
    createdOrder: 8,
    freeMatch: ['火曜 4限', '木曜 2限'],
    konomiCards: ['読書・ビジネス・法学', 'ゲーム・ボドゲ', 'ラーメン・学食開拓'],
    specs: {
      height: '177cm',
      birthplace: '滋賀県',
      bloodType: 'B型',
      mbti: 'ENTP',
      alcohol: '飲む',
      smoking: '吸わない',
      holiday: '土日休み',
      replyPace: '1日に数回しっかり',
      meetPref: '図書館かキャリアセンター周辺で相談',
      bio: '28卒就活とゼミのまちづくり調査並行中！ES見せ合いやボドゲ会できる人歓迎です。',
    },
    photos: [
      { scene: 'library_desk', caption: 'ゼミ発表資料作成中' },
      { scene: 'kyoto_walk', caption: 'フィールドワーク帰り' },
    ],
    qa: [
      { q: '一緒にやってみたいこと', a: '模擬GDやケース面接の練習仲間を増やしたいです。' },
    ],
  },
  {
    id: 'kt9',
    name: 'さくら',
    ageOrYear: '18歳 · 1回生',
    sub: '産業社会学部 · 1回生',
    gender: '女性',
    faculty: '産業社会学部',
    yearNum: 1,
    showGender: true,
    showFaculty: true,
    showGrade: true,
    purposeBadge: 'ごはん・カフェ仲間',
    doodleIdx: 22,
    liked: false,
    matched: false,
    idVerified: false,
    commonCourses: ['基礎演習ゼミ'],
    promotedToMap: false,
    footprintAt: '32分前',
    createdOrder: 9,
    freeMatch: ['月曜 4限', '水曜 2限'],
    konomiCards: ['スイーツ・抹茶・純喫茶', '写真・フィルムカメラ', '映画・深夜アニメ'],
    specs: {
      height: '156cm',
      birthplace: '奈良県',
      bloodType: 'O型',
      mbti: 'INFP',
      alcohol: '飲まない',
      smoking: '吸わない',
      holiday: '土日休み',
      replyPace: 'マイペースにやりとり',
      meetPref: 'まずはメッセージで仲良くなりたい',
      bio: '1回生です！まだ学内のカフェや履修のコツがよく分からないので先輩や同級生とお話しできたら嬉しいです🌱',
    },
    photos: [
      { scene: 'matcha_film', caption: '京都の純喫茶めぐり' },
      { scene: 'campus_coffee', caption: '空きコマカフェ' },
    ],
    qa: [
      { q: 'キャンパスでよくいる場所', a: '以学館の近くか生協のベーカリーコーナーにいます！' },
    ],
  },
];

export const INITIAL_KOMA_THREADS: KomaThread[] = [
  {
    id: 'kth1', profileId: 'kt2', name: 'そうた', sub: '映像学部 · 2回生', doodleIdx: 29, unread: true, time: '5分前',
    messages: [
      { id: 'km1', from: 'them', type: 'text', text: 'フィード投稿見ました！水曜3限空きコマ同じですね', time: '12:10' },
      { id: 'km2', from: 'them', type: 'onetime', scene: 'vinyl_corner', label: '1回表示の写真 · 10秒', opened: false, time: '12:11' },
    ],
  },
  {
    id: 'kth2', profileId: 'kt7', name: 'みお', sub: '国際関係学部 · 3回生', doodleIdx: 18, unread: true, time: '18分前',
    messages: [
      { id: 'km3', from: 'me', type: 'text', text: 'Academic English 同じ授業ですね！プレゼンの準備進みましたか？', time: '11:52' },
      { id: 'km4', from: 'them', type: 'text', text: 'おお！同じなんですね🙌 まだテーマ迷ってて…今度空きコマに少し情報交換しませんか？', time: '11:58' },
    ],
  },
  {
    id: 'kth3', profileId: 'kt4', name: 'れん', sub: '理工学部 · 4回生', doodleIdx: 34, unread: false, time: '昨日',
    messages: [
      { id: 'km5', from: 'them', type: 'text', text: '今度一乗寺のラーメンか学食開拓行きましょう〜！', time: '昨日' },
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
    title: '3限空きコマで課題しつつお茶しませんか',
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

const DEMO_POST_IDS = new Set(INITIAL_POSTS.map((p) => p.id));
const DEMO_FRIEND_NOTE_IDS = new Set(INITIAL_FRIEND_NOTES.map((n) => n.id));
const DEMO_DM_THREAD_IDS = new Set(INITIAL_DM_THREADS.map((t) => t.id));
const DEMO_KOMA_PROFILE_IDS = new Set(INITIAL_KOMA_PROFILES.map((p) => p.id));
const DEMO_KOMA_THREAD_IDS = new Set(INITIAL_KOMA_THREADS.map((t) => t.id));
const DEMO_MAP_PIN_IDS = new Set(
  Object.values(INITIAL_CAMPUS_DATA).flatMap((c) => c.pins.map((p) => p.id))
);

export function shouldUseDemoSeeds(sessionUserId?: string | null, userEmail?: string | null): boolean {
  if (typeof sessionUserId === 'string' && sessionUserId.trim().length > 0) {
    return false;
  }
  if (typeof userEmail === 'string' && userEmail.trim().toLowerCase() === 'wootama0@protonmail.ch') {
    return true;
  }
  return IS_DEMO_SEED_ENABLED;
}

export function isDemoMapPinId(pinId: string): boolean {
  return (
    DEMO_MAP_PIN_IDS.has(pinId) ||
    pinId.startsWith('qa_pulse_') ||
    (/^mp_[a-z0-9]+_\d+$/i.test(pinId) && !pinId.startsWith('mp_promoted_'))
  );
}

export function stripDemoPinsFromCampusData(
  campusData: Record<CampusName, CampusMapData>
): Record<CampusName, CampusMapData> {
  const next: Record<CampusName, CampusMapData> = {};
  for (const [key, val] of Object.entries(campusData)) {
    next[key] = {
      ...val,
      pins: (val.pins ?? []).filter((pin) => !isDemoMapPinId(pin.id)),
    };
  }
  return next;
}

export function getInitialDemoCampusData(allowDemo = IS_DEMO_SEED_ENABLED): Record<CampusName, CampusMapData> {
  return allowDemo ? INITIAL_CAMPUS_DATA : stripDemoPinsFromCampusData(INITIAL_CAMPUS_DATA);
}

export function filterOutDemoPosts(posts: PostItem[]): PostItem[] {
  return posts.filter((p) => !DEMO_POST_IDS.has(p.id) && !p.id.startsWith('qa_pulse_'));
}

export function filterOutDemoFriendNotes(notes: FriendNote[]): FriendNote[] {
  return notes.filter((n) => !DEMO_FRIEND_NOTE_IDS.has(n.id) && !n.id.startsWith('qa_pulse_'));
}

export function filterOutDemoDmThreads(threads: DmThread[]): DmThread[] {
  return threads.filter((t) => !DEMO_DM_THREAD_IDS.has(t.id) && !t.id.startsWith('qa_pulse_'));
}

export function filterOutDemoKomaProfiles(profiles: KomaProfile[]): KomaProfile[] {
  return profiles.filter((p) => !DEMO_KOMA_PROFILE_IDS.has(p.id) && !p.id.startsWith('qa_pulse_'));
}

export function filterOutDemoKomaThreads(threads: KomaThread[]): KomaThread[] {
  return threads.filter((t) => !DEMO_KOMA_THREAD_IDS.has(t.id) && !t.id.startsWith('qa_pulse_'));
}

export function getInitialDemoPosts(allowDemo = IS_DEMO_SEED_ENABLED): PostItem[] {
  return allowDemo ? INITIAL_POSTS : [];
}

export function getInitialDemoFriendNotes(allowDemo = IS_DEMO_SEED_ENABLED): FriendNote[] {
  return allowDemo ? INITIAL_FRIEND_NOTES : [];
}

export function getInitialDemoDmThreads(allowDemo = IS_DEMO_SEED_ENABLED): DmThread[] {
  return allowDemo ? INITIAL_DM_THREADS : [];
}

export function getInitialDemoKomaProfiles(allowDemo = IS_DEMO_SEED_ENABLED): KomaProfile[] {
  return allowDemo ? INITIAL_KOMA_PROFILES : [];
}

export function getInitialDemoKomaThreads(allowDemo = IS_DEMO_SEED_ENABLED): KomaThread[] {
  return allowDemo ? INITIAL_KOMA_THREADS : [];
}

export function getInitialDemoPlans(allowDemo = IS_DEMO_SEED_ENABLED): Record<PlanCode, TimetableCourse[]> {
  return allowDemo ? INITIAL_PLANS : { A: [], B: [], C: [] };
}

export function getInitialDemoNotifications(allowDemo = IS_DEMO_SEED_ENABLED): AppNotificationItem[] {
  if (!allowDemo) {
    return [
      {
        id: 'notif_welcome_1',
        kind: 'system',
        title: '初期設定が完了しました',
        body: '時間割・掲示板・マップの準備が整いました。',
        time: 'たった今',
        read: false,
        targetTab: 1,
      },
    ];
  }
  return [
    {
      id: 'notif_welcome_1',
      kind: 'system',
      title: '初期設定が完了しました',
      body: '時間割・掲示板・マップ・コマ友（QAモック）の準備が整いました。',
      time: 'たった今',
      read: false,
      targetTab: 1,
    },
    {
      id: 'notif_cancel_demo_1',
      kind: 'cancel',
      title: '休講・欠席リマインダー',
      body: '授業カードをタップすると欠席回数や休講メモを記録できます。',
      time: '今日',
      read: true,
      targetTab: 1,
    },
    {
      id: 'notif_qa_reply_1',
      kind: 'reply',
      title: '「憲法Ⅰ、第3回のレジュメ…」に返信があります',
      body: 'ポータルにPDFまだ上がってるから昼休みに刷れるよ',
      time: '3分前',
      read: false,
      targetTab: 0,
      targetPostId: 'p1',
    },
  ];
}
