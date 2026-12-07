import { getSupportedUniversity } from '@/data/universities';

/**
 * Authentic undergraduate faculties (学部 / 学域 / 学院 / 学群) for every pre-seeded university.
 * Keys match `id` in `src/data/universities.ts`.
 */
export const UNIVERSITY_FACULTIES_BY_ID: Record<string, string[]> = {
  ritsumei: [
    '法学部', '経済学部', '経営学部', '産業社会学部', '国際関係学部', '文学部', '映像学部',
    '政策科学部', '総合心理学部', 'グローバル教養学部', '理工学部', '情報理工学部',
    '生命科学部', '薬学部', 'スポーツ健康科学部', '食マネジメント学部',
  ],
  doshisha: [
    '神学部', '文学部', '社会学部', '法学部', '経済学部', '商学部', '政策学部',
    '文化情報学部', '理工学部', '生命医科学部', 'スポーツ健康科学部', '心理学部',
    'グローバル・コミュニケーション学部', 'グローバル地域文化学部',
  ],
  kwangaku: [
    '神学部', '文学部', '社会学部', '法学部', '経済学部', '商学部', '人間福祉学部',
    '国際学部', '教育学部', '総合政策学部', '理学部', '工学部', '生命環境学部', '建築学部',
  ],
  kansai: [
    '法学部', '文学部', '経済学部', '商学部', '社会学部', '政策創造学部', '外国語学部',
    '人間健康学部', '総合情報学部', '社会安全学部', 'システム理工学部', '環境都市工学部',
    '化学生命工学部', 'ビジネスデータサイエンス学部',
  ],
  kyoto: [
    '総合人間学部', '文学部', '教育学部', '法学部', '経済学部', '理学部',
    '医学部', '薬学部', '工学部', '農学部',
  ],
  osaka: [
    '文学部', '人間科学部', '外国語学部', '法学部', '経済学部', '理学部',
    '医学部', '歯学部', '薬学部', '工学部', '基礎工学部',
  ],
  kobe: [
    '文学部', '国際人間科学部', '法学部', '経済学部', '経営学部', '理学部',
    '医学部', '工学部', '農学部', '海洋政策科学部', 'システム情報学部',
  ],
  kindai: [
    '法学部', '経済学部', '経営学部', '理工学部', '建築学部', '薬学部', '文芸学部',
    '総合社会学部', '国際学部', '情報学部', '農学部', '医学部', '生物理工学部',
    '工学部', '産業理工学部',
  ],
  ryukoku: [
    '文学部', '経済学部', '経営学部', '法学部', '政策学部', '国際学部',
    '先端理工学部', '社会学部', '農学部', '心理学部',
  ],
  kyotosangyo: [
    '経済学部', '経営学部', '法学部', '現代社会学部', '国際関係学部',
    '外国語学部', '文化学部', '理学部', '情報理工学部', '生命科学部',
  ],
  konan: [
    '文学部', '理工学部', '経済学部', '法学部', '経営学部',
    '知能情報学部', 'マネジメント創造学部', 'フロンティアサイエンス学部',
  ],

  utokyo: [
    '教養学部（前期課程）', '教養学部（後期課程）', '法学部', '医学部', '工学部',
    '文学部', '理学部', '農学部', '経済学部', '教育学部', '薬学部',
  ],
  isct: [
    '理学院', '工学院', '物質理工学院', '情報理工学院', '生命理工学院',
    '環境・社会理工学院', '医学部', '歯学部',
  ],
  hitotsubashi: ['商学部', '経済学部', '法学部', '社会学部', 'ソーシャル・データサイエンス学部'],
  waseda: [
    '政治経済学部', '法学部', '文化構想学部', '文学部', '教育学部', '商学部',
    '基幹理工学部', '創造理工学部', '先進理工学部', '社会科学部', '人間科学部',
    'スポーツ科学部', '国際教養学部',
  ],
  sophia: [
    '神学部', '文学部', '総合人間科学部', '法学部', '経済学部',
    '外国語学部', '総合グローバル学部', '国際教養学部', '理工学部',
  ],
  tus: [
    '理学部第一部', '理学部第二部', '工学部', '薬学部', '創域理工学部', '先進工学部', '経営学部',
  ],
  icu: ['教養学部'],
  meiji: [
    '法学部', '商学部', '政治経済学部', '文学部', '理工学部',
    '農学部', '経営学部', '情報コミュニケーション学部', '国際日本学部', '総合数理学部',
  ],
  aogaku: [
    '文学部', '教育人間科学部', '経済学部', '法学部', '経営学部', '国際政治経済学部',
    '総合文化政策学部', '理工学部', '社会情報学部', '地球社会共生学部', 'コミュニティ人間科学部',
  ],
  rikkyo: [
    '文学部', '異文化コミュニケーション学部', '経済学部', '経営学部', '理学部',
    '社会学部', '法学部', '観光学部', 'コミュニティ福祉学部', '現代心理学部',
    'スポーツウエルネス学部', 'グローバル・リベラルアーツ・プログラム（GLAP）',
  ],
  chuo: [
    '法学部', '経済学部', '商学部', '理工学部', '文学部', '総合政策学部', '国際経営学部', '国際情報学部',
  ],
  hosei: [
    '法学部', '文学部', '経営学部', '国際文化学部', '人間環境学部', 'キャリアデザイン学部',
    'デザイン工学部', 'グローバル教養学部（GIS）', '経済学部', '社会学部', '現代福祉学部',
    'スポーツ健康学部', '情報科学部', '理工学部', '生命科学部',
  ],
  gakushuin: ['法学部', '経済学部', '文学部', '理学部', '国際社会科学部'],
  nihon: [
    '法学部', '文理学部', '経済学部', '商学部', '芸術学部', '国際関係学部', '危機管理学部',
    'スポーツ科学部', '理工学部', '生産工学部', '工学部', '医学部', '歯学部',
    '松戸歯学部', '生物資源科学部', '薬学部',
  ],
  toyo: [
    '文学部', '経済学部', '経営学部', '法学部', '社会学部', '国際学部', '国際観光学部',
    '情報連携学部（INIAD）', '福祉社会デザイン学部', '健康スポーツ科学部', '理工学部',
    '総合情報学部', '生命科学部', '食環境科学部',
  ],
  komazawa: [
    '仏教学部', '文学部', '経済学部', '法学部', '経営学部', '医療健康科学部', 'グローバル・メディア・スタディーズ学部',
  ],
  senshu: [
    '経済学部', '法学部', '経営学部', '商学部', '文学部', 'ネットワーク情報学部', '人間科学部', '国際コミュニケーション学部',
  ],
  teikyo: [
    '医学部', '薬学部', '経済学部', '法学部', '文学部', '外国語学部', '教育学部',
    '理工学部', '医療技術学部', '福岡医療技術学部',
  ],
  meijigakuin: ['文学部', '経済学部', '社会学部', '法学部', '国際学部', '心理学部'],
  seikei: ['経済学部', '経営学部', '法学部', '文学部', '理工学部'],
  kokugakuin: ['文学部', '神道文化学部', '法学部', '経済学部', '人間開発学部', '観光まちづくり学部'],
  shibaura: ['工学部', 'システム理工学部', 'デザイン工学部', '建築学部'],
  chibatech: ['工学部', '創造工学部', '先進工学部', '情報変革科学部', '未来変革科学部'],
  tsukuba: [
    '人文・文化学群', '社会・国際学群', '人間学群', '生命環境学群',
    '理工学群', '情報学群', '医学群', '体育専門学群', '芸術専門学群',
  ],
  chiba: [
    '国際教養学部', '文学部', '法政経学部', '教育学部', '理学部',
    '工学部', '園芸学部', '医学部', '薬学部', '看護学部', '情報・データサイエンス学部',
  ],
  ynu: ['教育学部', '経済学部', '経営学部', '理工学部', '都市科学部'],
  tmu: ['人文社会学部', '法学部', '経済経営学部', '理学部', '都市環境学部', 'システムデザイン学部', '健康福祉学部'],
  tufs: ['言語文化学部', '国際社会学部', '国際日本学部'],
  ocha: ['文教育学部', '理学部', '生活科学部', '共創工学部'],

  hokudai: [
    '総合入試（文系）', '総合入試（理系）', '文学部', '教育学部', '法学部', '経済学部',
    '理学部', '医学部', '歯学部', '薬学部', '工学部', '農学部', '獣医学部', '水産学部',
  ],
  tohoku: ['文学部', '教育学部', '法学部', '経済学部', '理学部', '医学部', '歯学部', '薬学部', '工学部', '農学部'],
  tohokugakuin: ['文学部', '経済学部', '経営学部', '法学部', '工学部', '人間科学部', '国際学部', '情報学部', '地域総合学部'],

  nagoya: ['文学部', '教育学部', '法学部', '経済学部', '情報学部', '理学部', '医学部', '工学部', '農学部'],
  kanazawa: ['融合学域', '人間社会学域', '理工学域', '医薬保健学域'],
  niigata: ['人文学部', '教育学部', '法学部', '経済科学部', '理学部', '医学部', '歯学部', '工学部', '農学部', '創生学部'],
  shinshu: ['人文学部', '教育学部', '経法学部', '理学部', '医学部', '工学部', '農学部', '繊維学部'],
  meijo: ['法学部', '経営学部', '経済学部', '外国語学部', '人間学部', '都市情報学部', '情報工学部', '理工学部', '農学部', '薬学部'],
  chukyo: ['文学部', '国際学部', '心理学部', '法学部', '総合政策学部', '経済学部', '経営学部', '現代社会学部', '工学部', 'スポーツ科学部'],

  hiroshima: [
    '総合科学部', '文学部', '教育学部', '法学部', '経済学部', '理学部',
    '医学部', '歯学部', '薬学部', '工学部', '生物生産学部', '情報科学部',
  ],
  okayama: [
    '文学部', '教育学部', '法学部', '経済学部', '理学部', '医学部', '歯学部',
    '薬学部', '工学部', '環境生命自然科学部', '農学部', 'グローバル・ディスカバリー・プログラム',
  ],

  kyushu: [
    '共創学部', '文学部', '教育学部', '法学部', '経済学部', '理学部',
    '医学部', '歯学部', '薬学部', '工学部', '芸術工学部', '農学部',
  ],
  kumamoto: ['文学部', '教育学部', '法学部', '理学部', '医学部', '薬学部', '工学部', '情報融合学環'],
  kagoshima: ['法文学部', '教育学部', '理学部', '医学部', '歯学部', '工学部', '農学部', '水産学部', '共同獣医学部'],
  fukuoka: ['人文学部', '法学部', '経済学部', '商学部', '商学部第二部', '理学部', '工学部', '医学部', '薬学部', 'スポーツ科学部'],
};

const DEFAULT_FACULTIES = ['法学部', '経済学部', '文学部', '理学部', '工学部'];

/** Prefix reading hints so faculties sort accurately in Japanese Hiragana 50-on order (あ→わ). */
const FACULTY_READING_PREFIXES: Array<[string, string]> = [
  ['アジア', 'あじあ'], ['異文化', 'いぶんか'], ['医', 'い'], ['医薬', 'いやく'],
  ['映像', 'えいぞう'], ['英語', 'えいご'], ['栄養', 'えいよう'],
  ['応用生物', 'おうようせいぶつ'],
  ['海洋', 'かいよう'], ['化学生命', 'かがくせいめい'], ['家政', 'かせい'], ['環境', 'かんきょう'], ['看護', 'かんご'],
  ['危機', 'きき'], ['基幹', 'きかん'], ['基礎工', 'きそこう'], ['教育', 'きょういく'], ['共創', 'きょうそう'], ['共同', 'きょうどう'], ['教養', 'きょうよう'],
  ['経営', 'けいえい'], ['経済', 'けいざい'], ['経法', 'けいほう'], ['芸術', 'げいじゅつ'], ['健康', 'けんこう'], ['言語', 'げんご'], ['現代', 'げんだい'], ['建築', 'けんちく'],
  ['工芸', 'こうげい'], ['工', 'こう'], ['航空', 'こうくう'], ['国際', 'こくさい'], ['コミュニティ', 'こみゅにてぃ'],
  ['サステイナビリティ', 'さすていなびりてい'], ['産業社会', 'さんぎょうしゃかい'], ['産業理工', 'さんぎょうりこう'],
  ['歯', 'し'], ['システム', 'しすてむ'], ['児童', 'じどう'], ['社会', 'しゃかい'], ['獣医', 'じゅうい'], ['商', 'しょう'], ['情報', 'じょうほう'], ['食', 'しょく'], ['神道', 'しんとう'], ['神', 'しん'], ['人文', 'じんぶん'], ['心身', 'しんしん'], ['心理', 'しんり'],
  ['水産', 'すいさん'], ['スポーツ', 'すぽーつ'],
  ['生活', 'せいかつ'], ['政経', 'せいけい'], ['政策', 'せいさく'], ['政治経済', 'せいじけいざい'], ['生物', 'せいぶつ'], ['生命', 'せいめい'], ['先進', 'せんしん'], ['先端', 'せんたん'],
  ['創造', 'そうぞう'], ['創域', 'そういき'], ['創生', 'そうせい'], ['総合', 'そうごう'], ['ソーシャル', 'そーしゃる'],
  ['体育', 'たいいく'], ['多文化', 'たぶんか'], ['地域', 'ちいき'], ['地球', 'ちきゅう'], ['知能', 'ちのう'],
  ['データ', 'でーた'], ['デザイン', 'でざいん'], ['電気', 'でんき'],
  ['都市', 'とし'],
  ['21世紀', 'にじゅういっせいき'], ['人間', 'にんげん'],
  ['ネットワーク', 'ねっとわーく'], ['農', 'のう'],
  ['ビジネスマネジメント', 'びじねすまねじめんと'], ['ビジネスデータ', 'びじねすでーた'],
  ['美術', 'びじゅつ'], ['仏教', 'ぶっきょう'], ['物質', 'ぶっしつ'], ['文化', 'ぶんか'], ['文学', 'ぶんがく'], ['文芸', 'ぶんげい'], ['文教育', 'ぶんきょういく'], ['文理', 'ぶんり'],
  ['法文', 'ほうぶん'], ['法政経', 'ほうせいけい'], ['法', 'ほう'],
  ['マネジメント', 'まねじめんと'], ['松戸歯', 'まつどし'], ['未来', 'みらい'], ['メディア', 'めでぃあ'],
  ['薬', 'やく'], ['融合', 'ゆうごう'],
  ['理学', 'りがく'], ['理', 'り'], ['理工', 'りこう'], ['リベラル', 'りべらる'],
];

const JA_COLLATOR = new Intl.Collator('ja');

function getFacultySortKey(name: string): string {
  for (const [prefix, yomi] of FACULTY_READING_PREFIXES) {
    if (name.startsWith(prefix)) {
      return yomi + name.slice(prefix.length);
    }
  }
  return name;
}

export function sortFacultiesGojuon(list: string[]): string[] {
  return [...list].sort((a, b) => JA_COLLATOR.compare(getFacultySortKey(a), getFacultySortKey(b)));
}

export function getFacultiesForUniversity(uniNameOrId: string): string[] {
  const meta = getSupportedUniversity(uniNameOrId);
  const raw = (meta && UNIVERSITY_FACULTIES_BY_ID[meta.id]) ?? DEFAULT_FACULTIES;
  return sortFacultiesGojuon(raw);
}

export function normalizeFacultyForUniversity(currentFaculty: string, uniNameOrId: string): string {
  const list = getFacultiesForUniversity(uniNameOrId);
  if (list.includes(currentFaculty)) return currentFaculty;
  return list[0] ?? currentFaculty;
}

const FACULTY_TO_CAMPUS_MAP: Record<string, Record<string, string>> = {
  ritsumei: {
    '法学部': '衣笠',
    '文学部': '衣笠',
    '産業社会学部': '衣笠',
    '国際関係学部': '衣笠',
    '経済学部': 'BKC',
    'スポーツ健康科学部': 'BKC',
    '食マネジメント学部': 'BKC',
    '理工学部': 'BKC',
    '生命科学部': 'BKC',
    '薬学部': 'BKC',
    '経営学部': 'OIC',
    '政策科学部': 'OIC',
    '総合心理学部': 'OIC',
    '映像学部': 'OIC',
    '情報理工学部': 'OIC',
    'グローバル教養学部': 'OIC',
  },
  doshisha: {
    '文化情報学部': '京田辺',
    '理工学部': '京田辺',
    '生命医科学部': '京田辺',
    'スポーツ健康科学部': '京田辺',
    '心理学部': '京田辺',
  },
  kwangaku: {
    '教育学部': '西宮聖和',
    '総合政策学部': '神戸三田',
    '理学部': '神戸三田',
    '工学部': '神戸三田',
    '生命環境学部': '神戸三田',
    '建築学部': '神戸三田',
  },
  kansai: {
    '総合情報学部': '高槻',
    '社会安全学部': '高槻ミューズ',
    '人間健康学部': '堺',
  },
  kyoto: {
    '工学部': '桂',
  },
  osaka: {
    '外国語学部': '箕面',
    '人間科学部': '吹田',
    '医学部': '吹田',
    '歯学部': '吹田',
    '薬学部': '吹田',
    '工学部': '吹田',
    '文学部': '豊中',
    '法学部': '豊中',
    '経済学部': '豊中',
    '理学部': '豊中',
    '基礎工学部': '豊中',
  },
  kobe: {
    '医学部': '楠',
    '海洋政策科学部': '深江',
  },
  kindai: {
    '農学部': '奈良',
    '医学部': 'おおさかメディカル',
  },
  ryukoku: {
    '先端理工学部': '瀬田',
    '社会学部': '瀬田',
    '農学部': '瀬田',
    '心理学部': '瀬田',
    '文学部': '大宮',
  },
  konan: {
    'マネジメント創造学部': '西宮',
    'フロンティアサイエンス学部': 'ポートアイランド',
  },
  utokyo: {
    '教養学部（前期課程）': '駒場',
    '教養学部（後期課程）': '駒場',
  },
  isct: {
    '医学部': '湯島',
    '歯学部': '湯島',
    '生命理工学院': 'すずかけ台',
  },
  waseda: {
    '文化構想学部': '戸山',
    '文学部': '戸山',
    '基幹理工学部': '西早稲田',
    '創造理工学部': '西早稲田',
    '先進理工学部': '西早稲田',
    '人間科学部': '所沢',
    'スポーツ科学部': '所沢',
  },
  tus: {
    '工学部': '葛飾',
    '先進工学部': '葛飾',
    '薬学部': '野田',
    '創域理工学部': '野田',
  },
  meiji: {
    '理工学部': '生田',
    '農学部': '生田',
    '国際日本学部': '中野',
    '総合数理学部': '中野',
  },
  aogaku: {
    '理工学部': '相模原',
    '社会情報学部': '相模原',
    '地球社会共生学部': '相模原',
    'コミュニティ人間科学部': '相模原',
  },
  rikkyo: {
    '観光学部': '新座',
    'コミュニティ福祉学部': '新座',
    '現代心理学部': '新座',
    'スポーツウエルネス学部': '新座',
  },
  chuo: {
    '理工学部': '後楽園',
    '法学部': '茗荷谷',
    '国際情報学部': '市ヶ谷田町',
  },
  hosei: {
    '経済学部': '多摩',
    '社会学部': '多摩',
    '現代福祉学部': '多摩',
    'スポーツ健康学部': '多摩',
    '情報科学部': '小金井',
    '理工学部': '小金井',
    '生命科学部': '小金井',
  },
  nihon: {
    '文理学部': '桜上水',
    '危機管理学部': '三軒茶屋',
    'スポーツ科学部': '三軒茶屋',
    '生産工学部': '津田沼・船橋',
    '理工学部': '津田沼・船橋',
    '薬学部': '津田沼・船橋',
    '松戸歯学部': '津田沼・船橋',
  },
  toyo: {
    '情報連携学部（INIAD）': '赤羽台',
    '福祉社会デザイン学部': '赤羽台',
    '健康スポーツ科学部': '赤羽台',
    '生命科学部': '朝霞',
    '食環境科学部': '朝霞',
    '理工学部': '川越',
    '総合情報学部': '川越',
  },
  senshu: {
    '経済学部': '生田',
    'ネットワーク情報学部': '生田',
    '人間科学部': '生田',
    '文学部': '生田',
  },
  teikyo: {
    '医学部': '板橋',
    '薬学部': '板橋',
    '医療技術学部': '板橋',
  },
  meijigakuin: {
    '国際学部': '横浜',
  },
  kokugakuin: {
    '人間開発学部': 'たまプラーザ',
    '観光まちづくり学部': 'たまプラーザ',
  },
  shibaura: {
    'システム理工学部': '大宮',
  },
  chiba: {
    '医学部': '亥鼻',
    '薬学部': '亥鼻',
    '看護学部': '亥鼻',
    '園芸学部': '松戸',
  },
  tmu: {
    'システムデザイン学部': '日野',
    '健康福祉学部': '荒川',
  },
  hokudai: {
    '水産学部': '函館',
  },
  tohoku: {
    '理学部': '青葉山',
    '薬学部': '青葉山',
    '工学部': '青葉山',
    '農学部': '青葉山',
    '医学部': '星陵',
    '歯学部': '星陵',
  },
  tohokugakuin: {
    '文学部': '土樋',
    '法学部': '土樋',
    '経済学部': '土樋',
    '経営学部': '土樋',
  },
  nagoya: {
    '医学部': '鶴舞',
  },
  kanazawa: {
    '医薬保健学域': '宝町・鶴間',
  },
  niigata: {
    '医学部': '旭町',
    '歯学部': '旭町',
  },
  shinshu: {
    '教育学部': '長野（工学・教育）',
    '工学部': '長野（工学・教育）',
    '繊維学部': '上田',
    '農学部': '伊那',
  },
  meijo: {
    '薬学部': '八事',
    '外国語学部': 'ナゴヤドーム前',
    '人間学部': 'ナゴヤドーム前',
    '都市情報学部': 'ナゴヤドーム前',
  },
  chukyo: {
    '工学部': '豊田',
    'スポーツ科学部': '豊田',
    '現代社会学部': '豊田',
  },
  hiroshima: {
    '医学部': '霞',
    '歯学部': '霞',
    '薬学部': '霞',
  },
  okayama: {
    '医学部': '鹿田',
    '歯学部': '鹿田',
  },
  kyushu: {
    '医学部': '病院',
    '歯学部': '病院',
    '薬学部': '病院',
    '芸術工学部': '大橋',
  },
  kumamoto: {
    '医学部': '本荘',
    '薬学部': '本荘',
  },
  kagoshima: {
    '医学部': '桜ヶ丘',
    '歯学部': '桜ヶ丘',
    '水産学部': '下荒田',
  },
};

interface GradeCampusRule {
  /** Matched faculties, or `'__ALL__'` when every undergraduate faculty follows the freshman/upperclassman rule. */
  faculties: string[] | '__ALL__';
  /** Maximum undergraduate year (inclusive) stationed at the freshman/lower-division campus (e.g. `1` or `2` or `3`). */
  maxYear: number;
  /** Campus used during `1..maxYear` (e.g. `'駒場'` for UTokyo 1-2yr, `'和泉'` for Meiji 1-2yr, `'川内'` for Tohoku 1yr). */
  lowerCampus: string;
}

/**
 * Grade-sensitive campus overrides across Japanese universities where freshmen/lower-division
 * students attend a general-education campus before moving to their faculty's specialist campus.
 */
const GRADE_SENSITIVE_CAMPUS_RULES: Record<string, GradeCampusRule[]> = {
  utokyo: [
    // All UTokyo undergraduates spend 1st–2nd year (前期課程) at Komaba regardless of intended major
    { faculties: '__ALL__', maxYear: 2, lowerCampus: '駒場' },
  ],
  isct: [
    // Science Tokyo Medicine/Dentistry 1st year attends liberal arts / Ookayama Day before Yushima
    { faculties: ['医学部', '歯学部'], maxYear: 1, lowerCampus: '大岡山' },
  ],
  kyoto: [
    // Kyoto Engineering spends years 1–3 primarily at Yoshida before 4th-year labs move to Katsura
    { faculties: ['工学部'], maxYear: 3, lowerCampus: '吉田' },
  ],
  osaka: [
    // Osaka Univ 1st-year common education gathers at Toyonaka before moving to Suita / Minoh
    {
      faculties: ['人間科学部', '医学部', '歯学部', '薬学部', '工学部', '外国語学部'],
      maxYear: 1,
      lowerCampus: '豊中',
    },
  ],
  kobe: [
    // Kobe Medicine 1st-year liberal arts classes are based at Rokkodai (Tsurukabuto)
    { faculties: ['医学部'], maxYear: 1, lowerCampus: '六甲台' },
  ],
  ryukoku: [
    // Ryukoku Faculty of Letters studies at Fukakusa for 1st–2nd year, then Omiya for 3rd–4th year
    { faculties: ['文学部'], maxYear: 2, lowerCampus: '深草' },
  ],
  meiji: [
    {
      faculties: ['法学部', '商学部', '政治経済学部', '文学部', '経営学部', '情報コミュニケーション学部'],
      maxYear: 2,
      lowerCampus: '和泉',
    },
  ],
  shibaura: [
    { faculties: ['工学部', 'デザイン工学部'], maxYear: 2, lowerCampus: '大宮' },
  ],
  chibatech: [
    // Chiba Institute of Technology: 1st–2nd year at Shin-Narashino, 3rd–4th year at Tsudanuma
    { faculties: '__ALL__', maxYear: 2, lowerCampus: '新習志野' },
  ],
  chiba: [
    // Chiba Horticulture 1st year general education at Nishi-Chiba before Matsudo in years 2–4
    { faculties: ['園芸学部'], maxYear: 1, lowerCampus: '西千葉' },
  ],
  hokudai: [
    // Hokkaido Fisheries spends 1st–2nd year in Sapporo before moving to Hakodate in 3rd–4th year
    { faculties: ['水産学部'], maxYear: 2, lowerCampus: '札幌' },
  ],
  tohoku: [
    // Tohoku 1st year gathers at Kawauchi for general education before Aobayama / Seiryo
    {
      faculties: ['理学部', '薬学部', '工学部', '農学部', '医学部', '歯学部'],
      maxYear: 1,
      lowerCampus: '川内',
    },
  ],
  kanazawa: [
    { faculties: ['医薬保健学域'], maxYear: 1, lowerCampus: '角間' },
  ],
  niigata: [
    { faculties: ['医学部', '歯学部'], maxYear: 1, lowerCampus: '五十嵐' },
  ],
  shinshu: [
    // All Shinshu freshmen attend 1st-year general education at Matsumoto
    { faculties: ['教育学部', '工学部', '繊維学部', '農学部'], maxYear: 1, lowerCampus: '松本' },
  ],
  okayama: [
    { faculties: ['医学部', '歯学部'], maxYear: 1, lowerCampus: '津島' },
  ],
  kyushu: [
    { faculties: ['医学部', '歯学部', '薬学部'], maxYear: 1, lowerCampus: '伊都' },
  ],
  kumamoto: [
    { faculties: ['医学部', '薬学部'], maxYear: 1, lowerCampus: '黒髪' },
  ],
  kagoshima: [
    { faculties: ['医学部', '歯学部'], maxYear: 1, lowerCampus: '郡元' },
  ],
  tmu: [
    // TMU 1st-2nd year Systems Design & 1st-year Health Sciences start at Minami-Osawa
    { faculties: ['システムデザイン学部'], maxYear: 2, lowerCampus: '南大沢' },
    { faculties: ['健康福祉学部'], maxYear: 1, lowerCampus: '南大沢' },
  ],
};

function parseStudentYearNumber(grade?: string | null): number | null {
  const clean = (grade ?? '').normalize('NFKC').trim();
  if (!clean) return null;
  if (/^(院生|修士|博士|M\d|D\d)/i.test(clean)) return 7;
  const match = clean.match(/^([1-6])/);
  return match ? Number(match[1]) : null;
}

/**
 * Maps a student's university + faculty (+ optional grade) to their primary campus name
 * so OCR matching, Map, station/rail lines, and transit notices lock cleanly to their actual campus.
 */
export function resolveCampusForFaculty(
  uniNameOrId: string,
  faculty?: string | null,
  availableCampusNames?: string[],
  grade?: string | null
): string {
  const meta = getSupportedUniversity(uniNameOrId);
  const candidates =
    availableCampusNames && availableCampusNames.length > 0
      ? availableCampusNames
      : meta?.campuses.map((c) => c.name) ?? [];
  const defaultCampus = candidates[0] ?? 'メイン';
  if (!meta) return defaultCampus;

  const f = (faculty ?? '').trim();
  const yearNum = parseStudentYearNumber(grade);

  if (yearNum !== null) {
    const gradeRules = GRADE_SENSITIVE_CAMPUS_RULES[meta.id];
    if (gradeRules) {
      for (const rule of gradeRules) {
        const matchesFaculty = rule.faculties === '__ALL__' || (f && rule.faculties.includes(f));
        if (matchesFaculty && yearNum <= rule.maxYear && candidates.includes(rule.lowerCampus)) {
          return rule.lowerCampus;
        }
      }
    }
  }

  if (!f) return defaultCampus;
  const uniMap = FACULTY_TO_CAMPUS_MAP[meta.id];
  const mapped = uniMap?.[f];
  if (mapped && candidates.includes(mapped)) {
    return mapped;
  }
  return defaultCampus;
}
