// Supabase Edge Function: sync-campus-convenience
// Crawls verified official university co-op cafeterias (west2-univ.jp / CoMenu+ / co-op portals),
// academic calendars (学年暦), campus shuttle/bus pages, and library/campus-life announcements
// across all 55 universities and stores them in `university_notices` with `expires_at`.
// Auth: Requires timing-safe match of SUPABASE_SERVICE_ROLE_KEY (Bearer) or X-Internal-Secret (INTERNAL_CRON_SECRET)
// Deploy: npx supabase functions deploy sync-campus-convenience --no-verify-jwt

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.46.1';
import { isAcademicNoticePushWorthy } from '../_shared/academicNoticeFilter.ts';
import {
  extractAcademicCalendarDdayAlert,
  shouldDispatchConveniencePush,
  type AcademicCalendarDdayAlert,
} from '../_shared/convenienceAlertPolicy.ts';
import {
  formatCafeteriaDefaultBody,
  truncatePushCopy,
} from '../_shared/pushCopyFormat.ts';
import {
  insertFreshInAppNotificationsAndDispatchPush,
  type NoticePushKind,
} from '../_shared/pushDispatch.ts';
import {
  BASE_CORS_HEADERS,
  getJstDateString,
  isSafeCampusConvenienceUrl,
  jsonResponse,
  sha256Hex,
  verifyInternalAdminAuth,
} from '../_shared/security.ts';

interface UniversityConvenienceTarget {
  universityId: string;
  shortName: string;
  officialRootUrl: string;
  newsFeedUrl: string;
  calendarUrl?: string;
  cafeteria?: {
    engine: 'west2' | 'comenu' | 'tokai_signage' | 'coop_page';
    url: string;
    fallbackUrl?: string;
    label: string;
    comenuSlug?: string;
    defaultShopId?: string;
  };
  shuttle?: {
    url?: string;
    hasDedicatedShuttle: boolean;
    label: string;
    summary: string;
  };
  libraryUrl?: string;
}

interface CafeteriaMenuItem {
  id?: string;
  name: string;
  price?: string;
  kcal?: number | null;
  allergens?: string[];
  detailUrl?: string;
}

interface CafeteriaHallSnapshot {
  hallId: string;
  name: string;
  campus?: string;
  hours?: string;
  sourceUrl?: string;
  items: CafeteriaMenuItem[];
}

interface ParsedConvenienceNotice {
  prefixKey: '【学食】' | '【学年暦】' | '【シャトルバス】' | '【図書館】' | '【学生生活】';
  title: string;
  body: string;
  sourceUrl: string;
  isImportant: boolean;
  expiresAtIso: string;
  campusCode: string;
  calendarLines?: string[];
  metadata?: Record<string, unknown> | null;
}

const WEST2_ALLERGEN_ICON_MAP: Record<string, string> = {
  egg: '卵',
  milk: '乳',
  dairy: '乳',
  wheat: '小麦',
  soba: 'そば',
  buckwheat: 'そば',
  peanut: '落花生',
  peanuts: '落花生',
  shrimp: 'えび',
  prawn: 'えび',
  crab: 'かに',
  walnut: 'くるみ',
  soybean: '大豆',
  soy: '大豆',
  chicken: '鶏肉',
  pork: '豚肉',
  beef: '牛肉',
  sesame: 'ごま',
  salmon: 'さけ',
  mackerel: 'さば',
  squid: 'いか',
  roe: 'いくら',
  ikura: 'いくら',
  abalone: 'あわび',
  orange: 'オレンジ',
  kiwi: 'キウイ',
  peach: 'もも',
  apple: 'りんご',
  banana: 'バナナ',
  yam: 'やまいも',
  gelatin: 'ゼラチン',
  almond: 'アーモンド',
  cashew: 'カシューナッツ',
  matsutake: 'まつたけ',
};

const HALL_CAMPUS_HINT_RULES: Record<string, Array<{ re: RegExp; campus: string }>> = {
  ritsumei: [
    { re: /ユニオン|リンク|BKC|びわこ/i, campus: 'BKC' },
    { re: /以学館|諒友館|存心館|衣笠/i, campus: '衣笠' },
    { re: /OIC|いばらき/i, campus: 'OIC' },
  ],
  doshisha: [
    { re: /今出川|良心館|明徳/i, campus: '今出川' },
    { re: /京田辺|紫苑館|ローム/i, campus: '京田辺' },
  ],
  kyoto: [
    { re: /桂/i, campus: '桂' },
    { re: /宇治/i, campus: '宇治' },
    { re: /中央|北部|吉田|ルネ|カンフォーラ/i, campus: '吉田' },
  ],
  osaka: [
    { re: /豊中/i, campus: '豊中' },
    { re: /吹田/i, campus: '吹田' },
    { re: /箕面/i, campus: '箕面' },
  ],
  kobe: [
    { re: /鶴甲|LANS|ベルボックス/i, campus: '鶴甲' },
    { re: /六甲台|アカデミア/i, campus: '六甲台' },
    { re: /深江|海事/i, campus: '深江' },
  ],
  ryukoku: [
    { re: /瀬田/i, campus: '瀬田' },
    { re: /深草/i, campus: '深草' },
    { re: /大宮/i, campus: '大宮' },
  ],
  utokyo: [
    { re: /駒場/i, campus: '駒場' },
    { re: /柏/i, campus: '柏' },
    { re: /本郷|中央|銀杏|メトロ|農学部|二食/i, campus: '本郷' },
  ],
  waseda: [
    { re: /所沢/i, campus: '所沢' },
    { re: /理工|西早稲田/i, campus: '西早稲田' },
    { re: /戸山/i, campus: '戸山' },
    { re: /大隈|早稲田/i, campus: '早稲田' },
  ],
  hokudai: [
    { re: /北部/i, campus: '北部' },
    { re: /中央|クラーク|エンレイソウ|百年/i, campus: '札幌' },
  ],
  kanazawa: [
    { re: /宝町|鶴間/i, campus: '宝町・鶴間' },
    { re: /角間/i, campus: '角間' },
  ],
  niigata: [
    { re: /旭町/i, campus: '旭町' },
    { re: /五十嵐/i, campus: '五十嵐' },
  ],
  kumamoto: [
    { re: /本荘|大江/i, campus: '本荘' },
    { re: /黒髪|北地区|南地区|FORICO/i, campus: '黒髪' },
  ],
  kagoshima: [
    { re: /桜ヶ丘/i, campus: '桜ヶ丘' },
    { re: /下荒田/i, campus: '下荒田' },
    { re: /郡元|中央|教育/i, campus: '郡元' },
  ],
  kwangaku: [
    { re: /ロビンフッド|三田/i, campus: '神戸三田' },
    { re: /BIG\s*PAPA|BIG\s*MAMA|Lunch\s*Box|Fresh\s*Box|上ケ原/i, campus: '西宮上ケ原' },
  ],
  nagoya: [
    { re: /鶴舞/i, campus: '鶴舞' },
    { re: /大幸/i, campus: '大幸' },
    { re: /北部|南部|フォレスト|Mei-dining|フロンテ|彩|東山/i, campus: '東山' },
  ],
  meijo: [
    { re: /八事|Dハーブ/i, campus: '八事' },
    { re: /ドーム/i, campus: 'ナゴヤドーム前' },
    { re: /天白|タワー75|グラン亭|パレット/i, campus: '天白' },
  ],
  chukyo: [
    { re: /豊田/i, campus: '豊田' },
    { re: /プラザ・リーブル|プラザ・ヴィー|名古屋/i, campus: '名古屋' },
  ],
  kyushu: [
    { re: /医系|病院/i, campus: '病院' },
    { re: /ビッグスカイ|イースト/i, campus: '伊都イースト' },
    { re: /さんど|QASIS|Big\s*Orange|センター/i, campus: '伊都センター' },
    { re: /E-Caf|どら|アグリ|ウェスト/i, campus: '伊都ウェスト' },
  ],
  aogaku: [
    { re: /相模原|G棟/i, campus: '相模原' },
    { re: /青山|7号館|17号館|チカナナ|イチナナ/i, campus: '青山' },
  ],
  tus: [
    { re: /カナル|みなも|赤レンガ|野田/i, campus: '野田' },
    { re: /葛飾/i, campus: '葛飾' },
    { re: /長万部/i, campus: '長万部' },
    { re: /8号館|10号館|富士見|神楽坂/i, campus: '神楽坂' },
  ],
  kansai: [
    { re: /高槻ミューズ|ミューズ/i, campus: '高槻ミューズ' },
    { re: /高槻/i, campus: '高槻' },
    { re: /堺/i, campus: '堺' },
    { re: /ディノア|法文坂|ソシオ|チルコロ|千里山/i, campus: '千里山' },
  ],
  okayama: [
    { re: /バンビ|ピオーネ|鹿田/i, campus: '鹿田' },
    { re: /マスカット|ピーチ|大学会館|津島/i, campus: '津島' },
  ],
  hiroshima: [
    { re: /ヴィオラ|プナナ|霞/i, campus: '霞' },
    { re: /東千田/i, campus: '東千田' },
    { re: /北1|北2|東食堂|西2|大学会館|BBB|東広島/i, campus: '東広島' },
  ],
  tohoku: [
    { re: /あおば|けやき|青葉山/i, campus: '青葉山' },
    { re: /みどり|星陵/i, campus: '星陵' },
    { re: /さくら|片平/i, campus: '片平' },
    { re: /川内|文系/i, campus: '川内' },
  ],
  isct: [
    { re: /すずかけ/i, campus: 'すずかけ台' },
    { re: /湯島/i, campus: '湯島' },
    { re: /大岡山|第一食堂|第二食堂/i, campus: '大岡山' },
  ],
  hosei: [
    { re: /多摩|6号館|11号館|17号館/i, campus: '多摩' },
    { re: /小金井|東館/i, campus: '小金井' },
    { re: /市ケ谷|市ヶ谷|ボアソナード|第一食堂/i, campus: '市ケ谷' },
  ],
  meiji: [
    { re: /和泉/i, campus: '和泉' },
    { re: /生田/i, campus: '生田' },
    { re: /中野/i, campus: '中野' },
    { re: /駿河台|スカイラウンジ|暁/i, campus: '駿河台' },
  ],
  rikkyo: [
    { re: /新座|フォレスト|こかげ/i, campus: '新座' },
    { re: /池袋|第一食堂|9号館|アイビー/i, campus: '池袋' },
  ],
  shibaura: [
    { re: /大宮/i, campus: '大宮' },
    { re: /豊洲/i, campus: '豊洲' },
  ],
  kokugakuin: [
    { re: /たまプラーザ|若木21/i, campus: 'たまプラーザ' },
    { re: /渋谷|メモリアル|和\[?NAGOMI/i, campus: '渋谷' },
  ],
  meijigakuin: [
    { re: /横浜/i, campus: '横浜' },
    { re: /白金/i, campus: '白金' },
  ],
  chuo: [
    { re: /後楽園/i, campus: '後楽園' },
    { re: /茗荷谷/i, campus: '茗荷谷' },
    { re: /多摩|ヒルトップ/i, campus: '多摩' },
  ],
  senshu: [
    { re: /神田/i, campus: '神田' },
    { re: /生田|VIEW|CABIN/i, campus: '生田' },
  ],
  teikyo: [
    { re: /板橋|ゴデレッチョ/i, campus: '板橋' },
    { re: /八王子|ソラティオ|蔦友館/i, campus: '八王子' },
  ],
  tmu: [
    { re: /日野/i, campus: '日野' },
    { re: /荒川/i, campus: '荒川' },
    { re: /南大沢/i, campus: '南大沢' },
  ],
  shinshu: [
    { re: /長野|工学|教育/i, campus: '長野' },
    { re: /上田|繊維/i, campus: '上田' },
    { re: /伊那|農学/i, campus: '伊那' },
    { re: /松本|あづみ|旭会館/i, campus: '松本' },
  ],
};

function resolveHallCampusLabel(universityId: string, hallName: string): string | undefined {
  for (const rule of HALL_CAMPUS_HINT_RULES[universityId] ?? []) {
    if (rule.re.test(hallName)) return rule.campus;
  }
  return undefined;
}

function normalizeMatchText(input: string): string {
  return input.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, '');
}

const DEFAULT_TARGETS: UniversityConvenienceTarget[] = [
  // 関西
  {
    universityId: 'ritsumei',
    shortName: '立命館',
    officialRootUrl: 'https://www.ritsumei.ac.jp/',
    newsFeedUrl: 'https://www.ritsumei.ac.jp/news/',
    calendarUrl: 'https://www.ritsumei.ac.jp/profile/info/calendar/',
    cafeteria: {
      engine: 'west2',
      url: 'https://west2-univ.jp/sp/ritsmei.php',
      label: '立命館生協食堂（衣笠・BKC・OIC）',
      defaultShopId: '650311',
    },
    shuttle: {
      url: 'https://www.ritsumei.ac.jp/accessmap/',
      hasDedicatedShuttle: true,
      label: 'キャンパス間シャトル・アクセスバス',
      summary: '衣笠・BKC・OIC間の連絡バス／南草津・茨木直通バス運行',
    },
  },
  {
    universityId: 'doshisha',
    shortName: '同志社',
    officialRootUrl: 'https://www.doshisha.ac.jp/',
    newsFeedUrl: 'https://www.doshisha.ac.jp/news/',
    calendarUrl: 'https://www.doshisha.ac.jp/student/index.html',
    cafeteria: {
      engine: 'west2',
      url: 'https://west2-univ.jp/sp/doshisha-univ.php',
      label: '同志社生協食堂（今出川・京田辺）',
      defaultShopId: '650220',
    },
    shuttle: {
      url: 'https://www.doshisha.ac.jp/information/campus/access/bus.html',
      hasDedicatedShuttle: true,
      label: '京田辺キャンパス バス運行案内',
      summary: '興戸駅・新田辺駅発着 奈良交通バスおよび京田辺連絡便',
    },
  },
  {
    universityId: 'kyoto',
    shortName: '京大',
    officialRootUrl: 'https://www.kyoto-u.ac.jp/ja',
    newsFeedUrl: 'https://www.kyoto-u.ac.jp/ja/rss.xml',
    cafeteria: {
      engine: 'west2',
      url: 'https://west2-univ.jp/sp/kyoto-univ.php',
      label: '京大生協食堂（中央・北部・吉田・桂）',
      defaultShopId: '650111',
    },
    shuttle: {
      url: 'https://www.kyoto-u.ac.jp/ja/access',
      hasDedicatedShuttle: true,
      label: '吉田・桂・宇治キャンパス連絡バス',
      summary: '吉田 ⇄ 桂キャンパス連絡バスおよびキャンパス周辺路線バス',
    },
  },
  {
    universityId: 'osaka',
    shortName: '阪大',
    officialRootUrl: 'https://www.osaka-u.ac.jp/ja',
    newsFeedUrl: 'https://www.osaka-u.ac.jp/++api++/ja/news/@search?sort_on=effective&sort_order=descending&b_size=15',
    cafeteria: {
      engine: 'west2',
      url: 'https://west2-univ.jp/sp/osaka-univ.php',
      label: '大阪大学生協食堂（豊中・吹田・箕面）',
      defaultShopId: '663252',
    },
    shuttle: {
      url: 'https://www.osaka-u.ac.jp/ja/access/top',
      hasDedicatedShuttle: true,
      label: '学内連絡バス（豊中・吹田・箕面）',
      summary: '豊中 ⇄ 吹田 ⇄ 箕面キャンパス間の学内連絡バス運行情報',
    },
  },
  {
    universityId: 'kobe',
    shortName: '神大',
    officialRootUrl: 'https://www.kobe-u.ac.jp/ja/',
    newsFeedUrl: 'https://www.kobe-u.ac.jp/ja/',
    cafeteria: {
      engine: 'west2',
      url: 'https://west2-univ.jp/sp/kobe-univ.php',
      label: '神戸大学生協食堂（鶴甲・六甲台）',
      defaultShopId: '677151',
    },
  },
  {
    universityId: 'kansai',
    shortName: '関大',
    officialRootUrl: 'https://www.kansai-u.ac.jp/ja/',
    newsFeedUrl: 'https://www.kansai-u.ac.jp/ja/',
    cafeteria: {
      engine: 'coop_page',
      url: 'https://www.kandai.ne.jp/food/shop.html',
      label: '関大生協 食堂・カフェ案内',
    },
  },
  {
    universityId: 'kwangaku',
    shortName: '関学',
    officialRootUrl: 'https://www.kwansei.ac.jp/',
    newsFeedUrl: 'https://www.kwansei.ac.jp/news/',
    cafeteria: {
      engine: 'west2',
      url: 'https://west2-univ.jp/sp/kg.php',
      label: '関学生協食堂（BIG MAMA・Fresh Box 他）',
      defaultShopId: '677252',
    },
    shuttle: {
      url: 'https://www.kwansei.ac.jp/access/',
      hasDedicatedShuttle: true,
      label: '西宮上ケ原 ⇄ 神戸三田シャトルバス',
      summary: '上ケ原・神戸三田キャンパス間シャトルおよび神姫バス案内',
    },
  },
  {
    universityId: 'kindai',
    shortName: '近大',
    officialRootUrl: 'https://www.kindai.ac.jp/',
    newsFeedUrl: 'https://www.kindai.ac.jp/',
    cafeteria: {
      engine: 'west2',
      url: 'https://west2-univ.jp/sp/kinki-univ.php',
      label: '近畿大学生協食堂（Cafeteria November）',
      defaultShopId: '661161',
    },
  },
  {
    universityId: 'ryukoku',
    shortName: '龍谷',
    officialRootUrl: 'https://www.ryukoku.ac.jp/',
    newsFeedUrl: 'https://www.ryukoku.ac.jp/nc/news/',
    cafeteria: {
      engine: 'west2',
      url: 'https://west2-univ.jp/sp/ryukoku.php',
      label: '龍谷大学生協食堂（深草・瀬田）',
      defaultShopId: '650521',
    },
  },
  {
    universityId: 'kyotosangyo',
    shortName: '京産',
    officialRootUrl: 'https://www.kyoto-su.ac.jp/',
    newsFeedUrl: 'https://www.kyoto-su.ac.jp/news/',
    cafeteria: {
      engine: 'coop_page',
      url: 'https://www.kyoto-su.ac.jp/campus/welfare/',
      label: '京都産業大学 学生食堂案内',
    },
  },
  {
    universityId: 'konan',
    shortName: '甲南',
    officialRootUrl: 'https://www.konan-u.ac.jp/',
    newsFeedUrl: 'https://www.konan-u.ac.jp/news/top',
    cafeteria: {
      engine: 'west2',
      url: 'https://west2-univ.jp/sp/konan-univ.php',
      label: '甲南生協食堂（Hirao Dining Hall 他）',
      defaultShopId: '677551',
    },
  },
  // 関東
  {
    universityId: 'utokyo',
    shortName: '東大',
    officialRootUrl: 'https://www.u-tokyo.ac.jp/ja/index.html',
    newsFeedUrl: 'https://www.u-tokyo.ac.jp/focus/ja/index.html',
    cafeteria: {
      engine: 'comenu',
      url: 'https://comenu.jp/tokyo-univ',
      label: '東大生協食堂（中央・駒場・銀杏 他）',
      comenuSlug: 'tokyo-univ',
      defaultShopId: '390144',
    },
    libraryUrl: 'https://www.lib.u-tokyo.ac.jp/ja',
  },
  {
    universityId: 'isct',
    shortName: '科学大',
    officialRootUrl: 'https://www.isct.ac.jp/ja',
    newsFeedUrl: 'https://www.isct.ac.jp/ja',
    cafeteria: { engine: 'coop_page', url: 'https://www.univcoop.jp/isct/time/', label: '東京科学大生協 食堂案内' },
  },
  {
    universityId: 'hitotsubashi',
    shortName: '一橋',
    officialRootUrl: 'https://www.hit-u.ac.jp/',
    newsFeedUrl: 'https://www.hit-u.ac.jp/news/',
    cafeteria: { engine: 'coop_page', url: 'https://www.univcoop.jp/hit-u/', label: '一橋大学生協 食堂・営業案内' },
  },
  {
    universityId: 'waseda',
    shortName: '早稲田',
    officialRootUrl: 'https://www.waseda.jp/top/',
    newsFeedUrl: 'https://www.waseda.jp/top/feed',
    cafeteria: {
      engine: 'comenu',
      url: 'https://comenu.jp/waseda-univ',
      label: '早稲田生協食堂（大隈・戸山・理工・所沢）',
      comenuSlug: 'waseda-univ',
      defaultShopId: '390243',
    },
    shuttle: {
      hasDedicatedShuttle: true,
      label: '早稲田 ⇄ 西早稲田 連絡バス・所沢スクールバス',
      summary: '早稲田〜西早稲田連絡バス／小手指駅〜所沢キャンパス スクールバス',
    },
  },
  {
    universityId: 'keio',
    shortName: '慶應',
    officialRootUrl: 'https://www.keio.ac.jp/',
    newsFeedUrl: 'https://www.students.keio.ac.jp/com/class/schedule/academic-calendar.html',
    calendarUrl: 'https://www.students.keio.ac.jp/com/class/schedule/academic-calendar.html',
    cafeteria: {
      engine: 'coop_page',
      url: 'https://www.univcoop.jp/keio/',
      label: '慶應生協 食堂・営業情報',
    },
    shuttle: {
      hasDedicatedShuttle: true,
      label: 'SFC 連節バス（ツインライナー）案内',
      summary: '湘南台駅・辻堂駅発 慶應義塾大学SFC行き直行・連節バス',
    },
  },
  {
    universityId: 'meiji',
    shortName: '明治',
    officialRootUrl: 'https://www.meiji.ac.jp/',
    newsFeedUrl: 'https://www.meiji.ac.jp/',
    calendarUrl: 'https://www.meiji.ac.jp/koho/academic_calendar/',
    cafeteria: {
      engine: 'coop_page',
      url: 'https://www.meiji.ac.jp/koho/studentsservice/',
      label: '明治大学 食堂・売店案内',
    },
    shuttle: {
      url: 'https://www.meiji.ac.jp/koho/campus_guide/suruga/access.html',
      hasDedicatedShuttle: false,
      label: '駿河台・和泉・生田・中野アクセス',
      summary: '各キャンパス最寄り駅および生田キャンパス周辺バス案内',
    },
    libraryUrl: 'https://www.meiji.ac.jp/koho/institution/library/',
  },
  {
    universityId: 'aogaku',
    shortName: '青学',
    officialRootUrl: 'https://www.aoyama.ac.jp/',
    newsFeedUrl: 'https://www.aoyama.ac.jp/news/',
    cafeteria: { engine: 'coop_page', url: 'https://www.aogaku-kobaikai.com/service/cafeteria.html', label: '青山学院 学生食堂・購買会案内' },
  },
  {
    universityId: 'rikkyo',
    shortName: '立教',
    officialRootUrl: 'https://www.rikkyo.ac.jp/',
    newsFeedUrl: 'https://www.rikkyo.ac.jp/news/',
    cafeteria: { engine: 'coop_page', url: 'https://www.rikkyo.ac.jp/campuslife/support/others/dinninghall.html', label: '立教大学 第一食堂・売店案内' },
  },
  {
    universityId: 'chuo',
    shortName: '中央',
    officialRootUrl: 'https://www.chuo-u.ac.jp/',
    newsFeedUrl: 'https://www.chuo-u.ac.jp/news/',
    calendarUrl: 'https://www.chuo-u.ac.jp/aboutus/overview/college_calendar/',
    cafeteria: { engine: 'coop_page', url: 'https://www.chuo-u.ac.jp/campuslife/tamacampus/facilities/commons/', label: '中央大学 食堂・ヒルトップ案内' },
    shuttle: {
      url: 'https://www.chuo-u.ac.jp/access/tama/',
      hasDedicatedShuttle: true,
      label: '多摩キャンパス モノレール・バス案内',
      summary: '中央大学・明星大学駅／立川・豊田・高幡不動方面バス案内',
    },
  },
  {
    universityId: 'hosei',
    shortName: '法政',
    officialRootUrl: 'https://www.hosei.ac.jp/',
    newsFeedUrl: 'https://www.hosei.ac.jp/info/',
    cafeteria: { engine: 'coop_page', url: 'https://www.univcoop.jp/hosei/', label: '法政大学生協 食堂・営業案内' },
    shuttle: {
      url: 'https://www.hosei.ac.jp/tama/access/',
      hasDedicatedShuttle: true,
      label: '多摩キャンパス急行バス・青バス',
      summary: '西八王子・めじろ台・相原駅発 多摩キャンパス急行バス／構内循環バス',
    },
  },
  {
    universityId: 'sophia',
    shortName: '上智',
    officialRootUrl: 'https://www.sophia.ac.jp/jpn/',
    newsFeedUrl: 'https://www.sophia.ac.jp/jpn/',
    cafeteria: { engine: 'coop_page', url: 'https://www.sophia.ac.jp/jpn/campuslife/', label: '上智大学 キャンパスライフ・食堂案内' },
    shuttle: {
      url: 'https://www.sophia.ac.jp/jpn/aboutsophia/access/',
      hasDedicatedShuttle: false,
      label: '四谷キャンパス アクセス案内',
      summary: 'JR・東京メトロ四ツ谷駅からのアクセス案内',
    },
  },
  {
    universityId: 'icu',
    shortName: 'ICU',
    officialRootUrl: 'https://www.icu.ac.jp/',
    newsFeedUrl: 'https://www.icu.ac.jp/news/',
    cafeteria: { engine: 'coop_page', url: 'https://www.icu.ac.jp/about/campus/', label: 'ICU 大学食堂・キャンパス施設案内' },
  },
  {
    universityId: 'tus',
    shortName: '理科大',
    officialRootUrl: 'https://www.tus.ac.jp/',
    newsFeedUrl: 'https://www.tus.ac.jp/today/',
    cafeteria: { engine: 'coop_page', url: 'https://www.tus.ac.jp/tuslife/campuslife/cafeteria/', label: '東京理科大学 学生食堂案内' },
  },
  {
    universityId: 'gakushuin',
    shortName: '学習院',
    officialRootUrl: 'https://www.univ.gakushuin.ac.jp/',
    newsFeedUrl: 'https://www.univ.gakushuin.ac.jp/news/',
    cafeteria: { engine: 'coop_page', url: 'https://g-shinshinkai.co.jp/', label: '学習院大学 学生食堂（学習院蓁々会）' },
  },
  {
    universityId: 'kokugakuin',
    shortName: '國學院',
    officialRootUrl: 'https://www.kokugakuin.ac.jp/',
    newsFeedUrl: 'https://www.kokugakuin.ac.jp/',
    cafeteria: { engine: 'coop_page', url: 'https://www.kgucoop.or.jp/dining.html', label: '國學院大學生協 食堂・営業案内' },
  },
  {
    universityId: 'seikei',
    shortName: '成蹊',
    officialRootUrl: 'https://www.seikei.ac.jp/university/',
    newsFeedUrl: 'https://www.seikei.ac.jp/university/news_topics/',
    cafeteria: { engine: 'coop_page', url: 'https://www.seikei.ac.jp/university/campuslife/refectory/', label: '成蹊大学 学生食堂・カフェテリア案内' },
  },
  {
    universityId: 'shibaura',
    shortName: '芝浦工',
    officialRootUrl: 'https://www.shibaura-it.ac.jp/',
    newsFeedUrl: 'https://www.shibaura-it.ac.jp/',
    cafeteria: { engine: 'coop_page', url: 'https://www.univcoop.jp/sit/', label: '芝浦工業大学生協 食堂・営業案内' },
  },
  {
    universityId: 'chiba',
    shortName: '千葉大',
    officialRootUrl: 'https://www.chiba-u.ac.jp/',
    newsFeedUrl: 'https://www.chiba-u.jp/news/',
    cafeteria: {
      engine: 'comenu',
      url: 'https://comenu.jp/chiba-univ',
      label: '千葉大学生協食堂',
      comenuSlug: 'chiba-univ',
      defaultShopId: '391606',
    },
  },
  {
    universityId: 'ynu',
    shortName: '横国',
    officialRootUrl: 'https://www.ynu.ac.jp/',
    newsFeedUrl: 'https://www.ynu.ac.jp/ynu-top/json/headlines/other/ynu.json',
    cafeteria: { engine: 'coop_page', url: 'https://www.univcoop.jp/ynu/', label: '横浜国立大学生協 食堂・営業案内' },
  },
  {
    universityId: 'tufs',
    shortName: '東外大',
    officialRootUrl: 'https://www.tufs.ac.jp/',
    newsFeedUrl: 'https://www.tufs.ac.jp/NEWS/',
    cafeteria: { engine: 'coop_page', url: 'https://www.univcoop.jp/tufs/', label: '東京外大生協 食堂・営業案内' },
  },
  {
    universityId: 'ocha',
    shortName: 'お茶大',
    officialRootUrl: 'https://www.ocha.ac.jp/',
    newsFeedUrl: 'https://www.ocha.ac.jp/pnews.html',
    cafeteria: { engine: 'coop_page', url: 'https://www.univcoop.jp/ocha/', label: 'お茶の水女子大生協 食堂・営業案内' },
  },
  {
    universityId: 'tmu',
    shortName: '都立大',
    officialRootUrl: 'https://www.tmu.ac.jp/',
    newsFeedUrl: 'https://www.tmu.ac.jp/news/',
    cafeteria: { engine: 'coop_page', url: 'https://www.univcoop.jp/tmu/', label: '東京都立大学生協 食堂・営業案内' },
  },
  {
    universityId: 'tsukuba',
    shortName: '筑波',
    officialRootUrl: 'https://www.tsukuba.ac.jp/',
    newsFeedUrl: 'https://www.tsukuba.ac.jp/news/',
    calendarUrl: 'https://www.tsukuba.ac.jp/campuslife/calendar-school/',
    cafeteria: { engine: 'coop_page', url: 'https://ssc.sec.tsukuba.ac.jp/office-of-student-welfare/temprary-menw', label: '筑波大学 食堂・キッチンカーメニュー' },
    shuttle: {
      url: 'https://www.tsukuba.ac.jp/access/',
      hasDedicatedShuttle: true,
      label: '筑波大学循環バス（右回り・左回り）',
      summary: 'つくばセンター ⇄ 第一〜第三エリア・春日・医学エリア循環バス',
    },
    libraryUrl: 'https://www.tsukuba.ac.jp/about/organization-library/',
  },
  {
    universityId: 'nihon',
    shortName: '日大',
    officialRootUrl: 'https://www.nihon-u.ac.jp/',
    newsFeedUrl: 'https://www.nihon-u.ac.jp/',
    cafeteria: { engine: 'coop_page', url: 'https://www.nihon-u.ac.jp/campuslife/', label: '日本大学 学生生活・食堂案内' },
  },
  {
    universityId: 'toyo',
    shortName: '東洋',
    officialRootUrl: 'https://www.toyo.ac.jp/',
    newsFeedUrl: 'https://www.toyo.ac.jp/news/feed.xml',
    cafeteria: { engine: 'coop_page', url: 'https://www.toyo.ac.jp/campuslife/', label: '東洋大学 学生生活・食堂案内' },
  },
  {
    universityId: 'komazawa',
    shortName: '駒澤',
    officialRootUrl: 'https://www.komazawa-u.ac.jp/',
    newsFeedUrl: 'https://www.komazawa-u.ac.jp/news/',
    cafeteria: { engine: 'coop_page', url: 'https://www.komazawa-u.ac.jp/facilities/komazawa-cless/', label: '駒澤大学 学生食堂・売店案内' },
  },
  {
    universityId: 'senshu',
    shortName: '専修',
    officialRootUrl: 'https://www.senshu-u.ac.jp/',
    newsFeedUrl: 'https://www.senshu-u.ac.jp/json/nabi00000285.json',
    cafeteria: { engine: 'coop_page', url: 'https://www.senshu-u.ac.jp/campuslife/', label: '専修大学 学生生活・食堂案内' },
  },
  {
    universityId: 'meijigakuin',
    shortName: '明学',
    officialRootUrl: 'https://www.meijigakuin.ac.jp/',
    newsFeedUrl: 'https://www.meijigakuin.ac.jp/news/',
    cafeteria: { engine: 'coop_page', url: 'https://www.meijigakuin.ac.jp/campuslife/lunchtime_shirokane/', label: '明治学院大学 学生食堂・ランチ案内' },
  },
  {
    universityId: 'teikyo',
    shortName: '帝京',
    officialRootUrl: 'https://www.teikyo-u.ac.jp/',
    newsFeedUrl: 'https://www.teikyo-u.ac.jp/',
    cafeteria: { engine: 'coop_page', url: 'https://www.teikyo-u.ac.jp/campus', label: '帝京大学 キャンパス・食堂案内' },
  },
  {
    universityId: 'chibatech',
    shortName: '千葉工',
    officialRootUrl: 'https://chibatech.ac.jp/',
    newsFeedUrl: 'https://chibatech.ac.jp/news/',
    cafeteria: { engine: 'coop_page', url: 'https://www.cit-s.com/', label: '千葉工業大学 学生食堂（CITサービス）' },
  },
  // 北海道・東北
  {
    universityId: 'hokudai',
    shortName: '北大',
    officialRootUrl: 'https://www.hokudai.ac.jp/',
    newsFeedUrl: 'https://www.hokudai.ac.jp/news/',
    cafeteria: {
      engine: 'comenu',
      url: 'https://comenu.jp/hokkaido-univ',
      label: '北大生協食堂（中央・北部・クラーク 他）',
      comenuSlug: 'hokkaido-univ',
      defaultShopId: '110130',
    },
  },
  {
    universityId: 'tohoku',
    shortName: '東北大',
    officialRootUrl: 'https://www.tohoku.ac.jp/japanese/',
    newsFeedUrl: 'https://www.tohoku.ac.jp/japanese/',
    cafeteria: {
      engine: 'coop_page',
      url: 'https://www.tohoku.u-coop.or.jp/foodservice/',
      label: '東北大学生協 食堂・店舗情報',
    },
    shuttle: {
      hasDedicatedShuttle: true,
      label: '青葉山・川内 キャンパスバス',
      summary: '川内 ⇄ 青葉山キャンパス連絡・地下鉄東西線アクセス',
    },
  },
  {
    universityId: 'tohokugakuin',
    shortName: '東北学院',
    officialRootUrl: 'https://www.tohoku-gakuin.ac.jp/',
    newsFeedUrl: 'https://www.tohoku-gakuin.ac.jp/info/',
    cafeteria: { engine: 'coop_page', url: 'https://www.tohoku-g.u-coop.or.jp/', label: '東北学院大学生協 食堂・営業案内' },
  },
  // 中部・北陸
  {
    universityId: 'nagoya',
    shortName: '名大',
    officialRootUrl: 'https://www.nagoya-u.ac.jp/',
    newsFeedUrl: 'https://www.nagoya-u.ac.jp/',
    cafeteria: {
      engine: 'tokai_signage',
      url: 'https://signage.univcoop-tokai.net/smt_menu_ants2/index.php?uv=15',
      fallbackUrl: 'https://www.nucoop.jp/food/',
      label: '名大生協食堂（北部・フォレスト・Mei-dining 他）',
    },
  },
  {
    universityId: 'kanazawa',
    shortName: '金大',
    officialRootUrl: 'https://www.kanazawa-u.ac.jp/',
    newsFeedUrl: 'https://www.kanazawa-u.ac.jp/news',
    cafeteria: {
      engine: 'west2',
      url: 'https://west2-univ.jp/sp/kanazawa-univ.php',
      label: '金沢大学生協食堂（角間・宝町）',
      defaultShopId: '617211',
    },
    shuttle: {
      hasDedicatedShuttle: true,
      label: '角間キャンパス 路線バス・アクセス',
      summary: '金沢駅兼六園口発 金沢大学（角間）行き北鉄バス運行案内',
    },
  },
  {
    universityId: 'niigata',
    shortName: '新大',
    officialRootUrl: 'https://www.niigata-u.ac.jp/',
    newsFeedUrl: 'https://www.niigata-u.ac.jp/news/',
    cafeteria: {
      engine: 'comenu',
      url: 'https://comenu.jp/niigata-univ',
      label: '新潟大学生協食堂（五十嵐・旭町）',
      comenuSlug: 'niigata-univ',
      defaultShopId: '397604',
    },
  },
  {
    universityId: 'shinshu',
    shortName: '信大',
    officialRootUrl: 'https://www.shinshu-u.ac.jp/',
    newsFeedUrl: 'https://www.shinshu-u.ac.jp/topics/',
    cafeteria: { engine: 'coop_page', url: 'https://www.univcoop.jp/shinshu/', label: '信州大学生協 食堂・営業案内' },
  },
  {
    universityId: 'meijo',
    shortName: '名城',
    officialRootUrl: 'https://www.meijo-u.ac.jp/',
    newsFeedUrl: 'https://www.meijo-u.ac.jp/news/',
    cafeteria: {
      engine: 'tokai_signage',
      url: 'https://signage.univcoop-tokai.net/smt_menu_ants2/index.php?uv=21',
      fallbackUrl: 'https://www.meijo-u.ac.jp/about/campus/',
      label: '名城大学生協食堂（天白・八事）',
    },
  },
  {
    universityId: 'chukyo',
    shortName: '中京',
    officialRootUrl: 'https://www.chukyo-u.ac.jp/',
    newsFeedUrl: 'https://www.chukyo-u.ac.jp/news/',
    cafeteria: {
      engine: 'tokai_signage',
      url: 'https://signage.univcoop-tokai.net/smt_menu_ants2/index.php?uv=17',
      fallbackUrl: 'https://www.chukyo-u.ac.jp/',
      label: '中京大学生協食堂（名古屋・豊田）',
    },
  },
  // 中国・四国
  {
    universityId: 'hiroshima',
    shortName: '広大',
    officialRootUrl: 'https://www.hiroshima-u.ac.jp/',
    newsFeedUrl: 'https://www.hiroshima-u.ac.jp/news',
    cafeteria: {
      engine: 'coop_page',
      url: 'https://www.hucoop.jp/food/index.html',
      label: '広大生協 食堂・ショップ案内',
    },
    shuttle: {
      url: 'https://www.hiroshima-u.ac.jp/access',
      hasDedicatedShuttle: true,
      label: '西条駅 ⇄ 東広島キャンパス 路線バス',
      summary: 'JR西条駅・東広島駅〜広島大学（東広島キャンパス）路線バス案内',
    },
  },
  {
    universityId: 'okayama',
    shortName: '岡大',
    officialRootUrl: 'https://www.okayama-u.ac.jp/',
    newsFeedUrl: 'https://www.okayama-u.ac.jp/',
    cafeteria: { engine: 'coop_page', url: 'https://vsign.jp/okadai/maruco/shops', fallbackUrl: 'https://www.okadai.coop/', label: '岡山大学生協 食堂・店舗案内' },
  },
  // 九州・沖縄
  {
    universityId: 'kyushu',
    shortName: '九大',
    officialRootUrl: 'https://www.kyushu-u.ac.jp/ja/',
    newsFeedUrl: 'https://www.kyushu-u.ac.jp/ja/notices/',
    calendarUrl: 'https://www.kyushu-u.ac.jp/ja/faculty/schedule/',
    cafeteria: {
      engine: 'coop_page',
      url: 'https://www.coop.kyushu-u.ac.jp/food/',
      label: '九大生協 食堂メニュー・営業情報',
    },
    shuttle: {
      url: 'https://www.kyushu-u.ac.jp/ja/campus/',
      hasDedicatedShuttle: true,
      label: '伊都キャンパス 昭和バス・学内連絡バス',
      summary: '九大学研都市駅 ⇄ 伊都キャンパス 昭和バス／ウエスト・センター間連絡',
    },
    libraryUrl: 'https://www.kyushu-u.ac.jp/ja/university/organization/toshokan',
  },
  {
    universityId: 'kumamoto',
    shortName: '熊大',
    officialRootUrl: 'https://www.kumamoto-u.ac.jp/',
    newsFeedUrl: 'https://www.kumamoto-u.ac.jp/whatsnew/news_gakusei',
    cafeteria: {
      engine: 'west2',
      url: 'https://west2-univ.jp/sp/kumamoto-univ.php',
      label: '熊本大学生協食堂（黒髪・本荘）',
      defaultShopId: '918831',
    },
  },
  {
    universityId: 'kagoshima',
    shortName: '鹿大',
    officialRootUrl: 'https://www.kagoshima-u.ac.jp/',
    newsFeedUrl: 'https://www.kagoshima-u.ac.jp/topics/',
    cafeteria: {
      engine: 'west2',
      url: 'https://west2-univ.jp/sp/kagoshima-univ.php',
      label: '鹿児島大学生協食堂（中央・教育・桜ヶ丘）',
      defaultShopId: '917731',
    },
  },
  {
    universityId: 'fukuoka',
    shortName: '福大',
    officialRootUrl: 'https://www.fukuoka-u.ac.jp/',
    newsFeedUrl: 'https://www.fukuoka-u.ac.jp/',
    cafeteria: { engine: 'coop_page', url: 'https://www.fukuoka-u.ac.jp/help/map/', label: '福岡大学 キャンパス・食堂案内' },
  },
];

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function sanitizeDbText(input: string): string {
  return input
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '');
}

function decodeHtmlText(input: string): string {
  return sanitizeDbText(
    input
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'")
      .replace(/&nbsp;|&emsp;|&ensp;|&thinsp;/g, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

function resolveSafeUrl(href: string, baseUrl: string): string | null {
  try {
    const resolved = new URL(href, baseUrl).toString();
    return isSafeCampusConvenienceUrl(resolved) ? resolved : null;
  } catch {
    return null;
  }
}

function getJstEndOfDayIso(daysAhead = 0): string {
  const jstDate = new Date(Date.now() + 9 * 3600_000 + daysAhead * 86_400_000)
    .toISOString()
    .slice(0, 10);
  return new Date(`${jstDate}T23:59:59+09:00`).toISOString();
}

function getJstScheduleModeLabel(): string {
  const dow = new Date(Date.now() + 9 * 3600_000).getUTCDay();
  if (dow === 0) return '日曜・祝日ダイヤ';
  if (dow === 6) return '土曜ダイヤ';
  return '平日ダイヤ';
}

async function fetchTextSafe(url: string, timeoutMs = 6500): Promise<{ text: string; finalUrl: string } | null> {
  if (!isSafeCampusConvenienceUrl(url)) return null;
  try {
    const resp = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'follow',
      headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml,application/xml,application/json;q=0.9,*/*;q=0.8' },
    });
    if (!resp.ok) return null;
    const finalUrl = resp.url || url;
    if (!isSafeCampusConvenienceUrl(finalUrl)) return null;
    const ct = resp.headers.get('content-type') ?? '';
    const buf = await resp.arrayBuffer();
    let text = new TextDecoder('utf-8', { fatal: false }).decode(buf);
    if (/shift_jis|sjis|x-sjis/i.test(ct) || /charset=["']?(?:shift_jis|x-sjis|sjis)/i.test(text.slice(0, 1200))) {
      try {
        text = new TextDecoder('shift_jis').decode(buf);
      } catch {
        // fallback to utf-8
      }
    } else if (/euc-jp/i.test(ct) || /charset=["']?euc-jp/i.test(text.slice(0, 1200))) {
      try {
        text = new TextDecoder('euc-jp').decode(buf);
      } catch {
        // fallback to utf-8
      }
    }
    return { text: text.slice(0, 350_000), finalUrl };
  } catch {
    return null;
  }
}

/** Parses Kyushu Univ Co-op monthly + weekly menu pages into multi-campus hall snapshots. */
export function parseKyushuCafeteriaHtml(
  monthlyHtml: string,
  weeklyHtml?: string | null,
  sourceUrl = 'https://www.coop.kyushu-u.ac.jp/menu-monthly/'
): CafeteriaHallSnapshot[] {
  const jst = new Date(Date.now() + 9 * 3600_000);
  const todayMd = `${jst.getUTCMonth() + 1}/${jst.getUTCDate()}`;
  const dailyItems: CafeteriaMenuItem[] = [];
  if (weeklyHtml) {
    const dayBlocks = [
      ...weeklyHtml.matchAll(/<article[^>]*class=["'][^"']*weekly-menu__day[^"']*["'][^>]*>([\s\S]*?)<\/article>/gi),
    ];
    let targetBlock = dayBlocks.find((b) => decodeHtmlText(b[1] ?? '').includes(todayMd))?.[1];
    if (!targetBlock) {
      targetBlock = dayBlocks.find((b) => !/休業/.test(decodeHtmlText(b[1] ?? '')))?.[1];
    }
    if (targetBlock) {
      const mealMatches = [
        ...targetBlock.matchAll(
          /alt=["'](昼食|夕食)["'][\s\S]{0,400}?<ul[^>]*class=["'][^"']*menu-plan__menu-list[^"']*["'][^>]*>([\s\S]*?)<\/ul>/gi
        ),
      ];
      for (const mm of mealMatches) {
        const mealLabel = mm[1] ?? '';
        const lis = [...(mm[2] ?? '').matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)]
          .map((x) => decodeHtmlText(x[1] ?? ''))
          .filter(Boolean);
        if (lis.length > 0 && !lis.every((x) => /休業/.test(x))) {
          dailyItems.push({ name: `【日替わり${mealLabel}】${lis.join('・')}` });
        }
      }
    }
  }

  const halls: CafeteriaHallSnapshot[] = [];
  const campusSections = [
    ...monthlyHtml.matchAll(
      /<section[^>]*class=["'][^"']*menu-month__campus[^"']*["'][^>]*>([\s\S]*?)(?=<section[^>]*class=["'][^"']*menu-month__campus|<\/main>|$)/gi
    ),
  ];
  for (const cs of campusSections) {
    const cBlock = cs[1] ?? '';
    const campusRaw = decodeHtmlText(cBlock.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i)?.[1] ?? '');
    const campus = campusRaw.includes('病院')
      ? '病院'
      : campusRaw.includes('イースト')
        ? '伊都イースト'
        : campusRaw.includes('センター')
          ? '伊都センター'
          : campusRaw.includes('ウェスト')
            ? '伊都ウェスト'
            : '伊都';
    const shopSections = [
      ...cBlock.matchAll(/<section[^>]*class=["'][^"']*menu-month__shop[^"']*["'][^>]*>([\s\S]*?)<\/section>/gi),
    ];
    for (const ss of shopSections) {
      const sBlock = ss[1] ?? '';
      const name = decodeHtmlText(sBlock.match(/<h3[^>]*>([\s\S]*?)<\/h3>/i)?.[1] ?? '');
      const shopId = sBlock.match(/<h3[^>]*id=["']([^"']+)["']/i)?.[1] ?? `kyushu_${halls.length + 1}`;
      if (!name) continue;
      const checkedWeek =
        sBlock.match(/<input[^>]+type=["']radio["'][^>]+value=["'](\d+)["'][^>]+checked/i)?.[1] ??
        sBlock.match(/<input[^>]+checked[^>]+value=["'](\d+)["']/i)?.[1] ??
        '1';
      const items: CafeteriaMenuItem[] = [...dailyItems];
      const rows = [...sBlock.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)];
      for (const row of rows) {
        const tdMatch = (row[1] ?? '').match(
          new RegExp(`<td[^>]*data-week=["']${checkedWeek}["'][^>]*>([\\s\\S]*?)<\\/td>`, 'i')
        );
        if (!tdMatch) continue;
        const dish = decodeHtmlText(tdMatch[1] ?? '');
        if (!dish || /^[-ー―]+$/.test(dish) || /^(?:日替定食|休業|未定)$/.test(dish)) continue;
        if (!items.some((i) => i.name === dish)) {
          items.push({ name: dish });
        }
        if (items.length >= 12) break;
      }
      if (items.length > 0) {
        halls.push({ hallId: shopId, name, campus, sourceUrl, items });
      }
    }
  }
  return halls;
}

/** Parses Aoyama Gakuin Kobaikai cafeteria page into halls with hours and priced items. */
export function parseAogakuCafeteriaHtml(
  html: string,
  sourceUrl = 'https://www.aogaku-kobaikai.com/service/cafeteria.html'
): CafeteriaHallSnapshot[] {
  const halls: CafeteriaHallSnapshot[] = [];
  const parts = html.split(/<h2[^>]*class=["'][^"']*dlb_subtitle2_03[^"']*["'][^>]*>/i);
  for (let i = 1; i < parts.length; i++) {
    const sec = parts[i] ?? '';
    const name = decodeHtmlText(sec.split(/<\/h2>/i)[0] ?? '');
    if (!name || !/食堂|カフェ/.test(name) || /について/.test(name)) continue;
    const loc = decodeHtmlText(
      sec.match(/<td[^>]*>\s*Location\s*<\/td>\s*<td[^>]*>([\s\S]*?)<\/td>/i)?.[1] ?? ''
    );
    const open = decodeHtmlText(
      sec.match(/<td[^>]*>\s*Open\s*<\/td>\s*<td[^>]*>([\s\S]*?)<\/td>/i)?.[1] ?? ''
    )
      .replace(/※最新の営業日程は.*$/, '')
      .trim();
    const campus = /相模原/.test(`${name} ${loc}`) ? '相模原' : '青山';
    const items: CafeteriaMenuItem[] = [];
    const menuIdx = sec.indexOf('おすすめメニュー');
    const menuPlain = menuIdx >= 0 ? decodeHtmlText(sec.slice(menuIdx)) : '';
    for (const m of menuPlain.matchAll(/メニュー名[:：]\s*([^価\n]{2,40}?)\s+価格[:：]\s*([0-9,]+円)/g)) {
      const dish = (m[1] ?? '').trim();
      const price = `¥${(m[2] ?? '').replace(/円/, '')}`;
      if (dish && !items.some((x) => x.name === dish)) {
        items.push({ name: dish, price });
      }
    }
    if (open || items.length > 0) {
      halls.push({
        hallId: `aogaku_${i}`,
        name,
        campus,
        ...(open ? { hours: open } : {}),
        sourceUrl,
        items,
      });
    }
  }
  return halls;
}

/** Parses Tokyo University of Science (TUS) cafeteria page into multi-campus halls, hours, and popular menus. */
export function parseTusCafeteriaHtml(
  html: string,
  sourceUrl = 'https://www.tus.ac.jp/tuslife/campuslife/cafeteria/'
): CafeteriaHallSnapshot[] {
  const halls: CafeteriaHallSnapshot[] = [];
  const clean = html
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ');
  const campMatches = [
    ...clean.matchAll(/<h2[^>]*>([\s\S]{0,160}?(?:神楽坂|野田|葛飾|長万部)キャンパス[\s\S]{0,80}?)<\/h2>/gi),
  ];
  for (let i = 0; i < campMatches.length; i++) {
    const start = campMatches[i].index ?? 0;
    const end = i + 1 < campMatches.length ? (campMatches[i + 1].index ?? clean.length) : clean.length;
    const sec = clean.slice(start, end);
    const heading = decodeHtmlText(campMatches[i][1] ?? '');
    const campus = heading.includes('神楽坂')
      ? '神楽坂'
      : heading.includes('野田')
        ? '野田'
        : heading.includes('葛飾')
          ? '葛飾'
          : heading.includes('長万部')
            ? '長万部'
            : '';
    if (!campus) continue;

    const tables = [...sec.matchAll(/<table[^>]*>([\s\S]*?)<\/table>/gi)].map((m) => m[1] ?? '');
    const hoursMap = new Map<string, { name: string; hours: string }>();
    if (tables[0]) {
      for (const tr of tables[0].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
        const th = decodeHtmlText((tr[1] ?? '').match(/<th[^>]*>([\s\S]*?)<\/th>/i)?.[1] ?? '');
        const tds = [...(tr[1] ?? '').matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((x) =>
          decodeHtmlText(x[1] ?? '')
        );
        const hr = tds.find((t) => /\d{1,2}[:：]\d{2}/.test(t));
        if (th && !/場所|営業|席数/.test(th) && hr && !/休業/.test(hr)) {
          hoursMap.set(th.replace(/\s+/g, ''), { name: th, hours: hr });
        }
      }
    }

    const popTable = tables.find((t) => /1位/.test(t));
    if (popTable) {
      const thead = popTable.match(/<thead[^>]*>([\s\S]*?)<\/thead>/i)?.[1] ?? '';
      const shopCols = [...thead.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/gi)]
        .map((m) => decodeHtmlText(m[1] ?? ''))
        .filter((x) => x && !/順位|人気/.test(x));
      const shopItems: CafeteriaMenuItem[][] = shopCols.map(() => []);
      const tbody = popTable.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/i)?.[1] ?? popTable;
      for (const tr of tbody.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
        const cells = [...(tr[1] ?? '').matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) =>
          decodeHtmlText(m[1] ?? '')
        );
        cells.forEach((dish, idx) => {
          if (idx < shopItems.length && dish && !/^(?:休業|なし|-|—)$/.test(dish)) {
            if (!shopItems[idx].some((x) => x.name === dish)) {
              shopItems[idx].push({ name: dish });
            }
          }
        });
      }
      shopCols.forEach((shopName, idx) => {
        if (shopItems[idx].length === 0) return;
        const hrInfo = hoursMap.get(shopName.replace(/\s+/g, ''));
        halls.push({
          hallId: `tus_${campus}_${idx + 1}`,
          name: shopName,
          campus,
          ...(hrInfo?.hours ? { hours: hrInfo.hours } : {}),
          sourceUrl,
          items: shopItems[idx],
        });
      });
    } else if (hoursMap.size > 0) {
      let idx = 0;
      for (const { name, hours } of hoursMap.values()) {
        idx += 1;
        halls.push({ hallId: `tus_${campus}_${idx}`, name, campus, hours, sourceUrl, items: [] });
      }
    }
  }
  return halls;
}

/** Parses Kansai Univ Co-op shop.html into halls and featured dishes. */
export function parseKandaiCafeteriaHtml(
  html: string,
  sourceUrl = 'https://www.kandai.ne.jp/food/shop.html'
): CafeteriaHallSnapshot[] {
  const halls: CafeteriaHallSnapshot[] = [];
  const splits = html.split(/<h4[^>]*class=["'][^"']*h4_fourthTitle[^"']*["'][^>]*>/i);
  for (let i = 1; i < splits.length; i++) {
    const sec = splits[i] ?? '';
    const name = decodeHtmlText(sec.split(/<\/h4>/i)[0] ?? '')
      .replace(/add_location\s*MAP/gi, '')
      .trim();
    if (!name) continue;
    const items: CafeteriaMenuItem[] = [];
    for (const m of sec.matchAll(/<p[^>]*class=["'][^"']*textS[^"']*["'][^>]*>([\s\S]*?)<\/p>/gi)) {
      const dish = decodeHtmlText(m[1] ?? '');
      if (
        dish &&
        dish.length >= 2 &&
        dish.length <= 36 &&
        !/^[※*]|MAP|税込|組合員|イメージ|組み合わせ自由/.test(dish) &&
        !items.some((x) => x.name === dish)
      ) {
        items.push({ name: dish });
      }
    }
    const campus = resolveHallCampusLabel('kansai', name) ?? '千里山';
    halls.push({ hallId: `kandai_${i}`, name, campus, sourceUrl, items });
  }
  return halls;
}

/** Parses Univ Co-op Vsign (maruco/shops) live cafeteria hours for Okayama & Hiroshima. */
export function parseVsignShopsHtml(
  html: string,
  universityId: string,
  sourceUrl: string
): CafeteriaHallSnapshot[] {
  const halls: CafeteriaHallSnapshot[] = [];
  const seenIds = new Set<string>();
  const NON_FOOD_RE =
    /ブック|書籍|ショップ|購買|トラベル|旅行|事務所|リビング|教科書|プレイガイド|サービスカウンター|理容|美容|コンビニ|住まい|自動車/;
  const FOOD_RE =
    /カフェテリア|食堂|レストラン|ダイニング|喫茶|カフェ|ベーカリー|パン|フード|弁当|ランチ|グリル|キッチン|ミール|BBB|大学会館/;
  const sections = html.split(/<h3[^>]*class=["'][^"']*bg-title-gray[^"']*["'][^>]*>/i);
  for (let i = 1; i < sections.length; i++) {
    const sec = sections[i] ?? '';
    const groupName = decodeHtmlText(sec.split(/<\/h3>/i)[0] ?? '');
    if (!groupName) continue;
    const cards = [...sec.matchAll(/<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)];
    for (const c of cards) {
      const href = c[1] ?? '';
      const block = c[2] ?? '';
      const subName = decodeHtmlText(
        block.match(/<span[^>]*class=["'][^"']*text[^"']*["'][^>]*>([\s\S]*?)<\/span>/i)?.[1] ?? ''
      );
      const hours = decodeHtmlText(
        block.match(/<div[^>]*class=["'][^"']*shop-day-times[^"']*["'][^>]*>([\s\S]*?)<\/div>/i)?.[1] ?? ''
      );
      if (subName && NON_FOOD_RE.test(subName)) continue;
      if (NON_FOOD_RE.test(groupName) && !FOOD_RE.test(subName)) continue;
      const cleanGroup = groupName.replace(/^(?:東広島|霞|東千田)キャンパス(?:・[^\s]+)?\s*(?:食堂)?\s*/, '').trim();
      const fullName =
        subName && (!cleanGroup || cleanGroup.includes(subName) || /福利会館|大学会館/.test(cleanGroup))
          ? subName
          : subName && cleanGroup
            ? `${cleanGroup} ${subName}`
            : subName || cleanGroup || groupName;
      if (!FOOD_RE.test(`${groupName} ${subName}`)) continue;
      const rawId = href.match(/\/shops\/(\d+)/)?.[1] ?? `${universityId}_${halls.length + 1}`;
      const hallId = `vsign_${rawId}`;
      if (seenIds.has(hallId)) continue;
      seenIds.add(hallId);
      const campus = resolveHallCampusLabel(universityId, `${groupName} ${fullName}`);
      halls.push({
        hallId,
        name: fullName,
        ...(campus ? { campus } : {}),
        ...(hours ? { hours } : {}),
        sourceUrl: resolveSafeUrl(href, sourceUrl) ?? sourceUrl,
        items: [],
      });
      if (halls.length >= 10) break;
    }
    if (halls.length >= 10) break;
  }
  return halls;
}

const VERIFIED_FALLBACK_HALLS: Record<string, Array<{ hallId: string; name: string; campus?: string; hours?: string }>> = {
  nagoya: [
    { hallId: 'nagoya_hokubu', name: '北部食堂 (Polaris Dining)', campus: '東山' },
    { hallId: 'nagoya_forest', name: 'フォレスト', campus: '東山' },
    { hallId: 'nagoya_mei', name: 'Mei-dining', campus: '東山' },
    { hallId: 'nagoya_nanbu', name: '南部食堂', campus: '東山' },
    { hallId: 'nagoya_igaku', name: '医学部食堂', campus: '鶴舞' },
    { hallId: 'nagoya_ib', name: 'IBカフェ', campus: '東山' },
  ],
  meijo: [
    { hallId: 'meijo_tower75', name: 'タワー75食堂', campus: '天白' },
    { hallId: 'meijo_grantei', name: 'グラン亭', campus: '天白' },
    { hallId: 'meijo_palette', name: 'パレット', campus: '天白' },
    { hallId: 'meijo_yagoto', name: '八事食堂 (Dハーブ)', campus: '八事' },
    { hallId: 'meijo_dome', name: 'ナゴヤドーム前食堂', campus: 'ナゴヤドーム前' },
  ],
  chukyo: [
    { hallId: 'chukyo_libre', name: 'プラザ・リーブル', campus: '名古屋' },
    { hallId: 'chukyo_vie', name: 'プラザ・ヴィー', campus: '名古屋' },
    { hallId: 'chukyo_toyota', name: '豊田食堂', campus: '豊田' },
  ],
  tohoku: [
    { hallId: 'tohoku_kawauchi', name: '川内の杜ダイニング', campus: '川内' },
    { hallId: 'tohoku_bunkei', name: '文系食堂', campus: '川内' },
    { hallId: 'tohoku_aoba', name: 'あおば食堂カフェテリア', campus: '青葉山' },
    { hallId: 'tohoku_keyaki', name: 'けやきダイニング', campus: '青葉山' },
    { hallId: 'tohoku_midori', name: 'みどり食堂', campus: '星陵' },
  ],
  tohokugakuin: [
    { hallId: 'tg_itsutsubashi', name: '五橋キャンパス食堂', campus: '五橋' },
    { hallId: 'tg_tsuchitoi', name: '土樋キャンパス食堂', campus: '土樋' },
  ],
  isct: [
    { hallId: 'isct_ookayama1', name: '大岡山 第一食堂', campus: '大岡山', hours: '11:00〜14:00' },
    { hallId: 'isct_ookayama2', name: '大岡山 第二食堂', campus: '大岡山', hours: '11:00〜20:00' },
    { hallId: 'isct_suzukakedai', name: 'すずかけ台食堂', campus: 'すずかけ台' },
    { hallId: 'isct_yushima', name: '湯島食堂', campus: '湯島' },
  ],
  hitotsubashi: [
    { hallId: 'hit_west', name: '西食堂', campus: '国立', hours: '昼 11:00-14:00 / 夜 17:30-19:30' },
    { hallId: 'hit_east', name: '東カフェテリア', campus: '国立', hours: '11:30〜13:30' },
  ],
  meiji: [
    { hallId: 'meiji_surugadai', name: 'スカイラウンジ暁（リバティタワー17F）', campus: '駿河台' },
    { hallId: 'meiji_izumi', name: '和泉の杜（食堂）', campus: '和泉' },
    { hallId: 'meiji_ikuta', name: '生田食堂館', campus: '生田' },
    { hallId: 'meiji_nakano', name: '中野カフェテリア', campus: '中野' },
  ],
  rikkyo: [
    { hallId: 'rikkyo_1st', name: '第一食堂', campus: '池袋' },
    { hallId: 'rikkyo_ivy', name: 'アイビーホール（5号館地下）', campus: '池袋' },
    { hallId: 'rikkyo_9th', name: '9号館軽食堂', campus: '池袋' },
    { hallId: 'rikkyo_niiza', name: 'フォレスト（新座食堂）', campus: '新座' },
  ],
  chuo: [
    { hallId: 'chuo_hilltop', name: 'ヒルトップ\'78', campus: '多摩' },
    { hallId: 'chuo_kourakuen', name: '後楽園キャンパス食堂', campus: '後楽園' },
    { hallId: 'chuo_myogadani', name: '茗荷谷キャンパス食堂', campus: '茗荷谷' },
  ],
  hosei: [
    { hallId: 'hosei_ichigaya', name: '第一食堂（ボアソナードタワーB1F）', campus: '市ケ谷' },
    { hallId: 'hosei_tama6', name: '6号館食堂（社会学部食堂）', campus: '多摩' },
    { hallId: 'hosei_tama11', name: '11号館食堂（経済学部食堂）', campus: '多摩' },
    { hallId: 'hosei_koganei', name: 'カフェテリア食堂（東館B1F）', campus: '小金井' },
  ],
  sophia: [
    { hallId: 'sophia_2gou', name: '2号館5階 学生食堂', campus: '四谷' },
    { hallId: 'sophia_11gou', name: '11号館ラウンジ (Sophia Garden)', campus: '四谷' },
    { hallId: 'sophia_9cafe', name: '9Cafe（9号館B1F）', campus: '四谷' },
    { hallId: 'sophia_halal', name: '東京ハラルデリ＆カフェ', campus: '四谷' },
  ],
  icu: [
    { hallId: 'icu_dining', name: '大学食堂 (Dining Hall)', campus: '三鷹' },
  ],
  gakushuin: [
    { hallId: 'gaku_duet', name: '学食デュエット（輔仁会館）', campus: '目白' },
    { hallId: 'gaku_sakura', name: 'さくらラウンジ', campus: '目白' },
  ],
  kokugakuin: [
    { hallId: 'kgu_memorial', name: 'メモリアルレストラン（渋谷3号館2F）', campus: '渋谷' },
    { hallId: 'kgu_nagomi', name: '和［NAGOMI］（渋谷3号館1F）', campus: '渋谷' },
    { hallId: 'kgu_wakagi21', name: '若木21食堂', campus: 'たまプラーザ' },
  ],
  seikei: [
    { hallId: 'seikei_1st', name: '第1学生食堂（学生会館1F）', campus: '吉祥寺' },
    { hallId: 'seikei_2nd', name: '第2学生食堂（学生会館2F）', campus: '吉祥寺' },
    { hallId: 'seikei_commichi', name: 'カフェ＆ホール COMMichi', campus: '吉祥寺' },
  ],
  shibaura: [
    { hallId: 'sit_toyosu', name: '豊洲カフェテリア', campus: '豊洲', hours: '11:30-14:00' },
    { hallId: 'sit_omiya', name: '大宮カフェテリア', campus: '大宮', hours: '11:00-14:30 / 17:00-19:20' },
  ],
  ynu: [
    { hallId: 'ynu_1st', name: '第一食堂', campus: '常盤台', hours: '11:00〜14:30' },
    { hallId: 'ynu_2nd', name: '第2食堂 / ruhe（ルーエ）', campus: '常盤台', hours: '昼 11:00〜14:30 / 夜 17:30〜20:00' },
    { hallId: 'ynu_shoca', name: '図書館カフェ shoca.', campus: '常盤台', hours: '11:00〜16:00' },
  ],
  tufs: [
    { hallId: 'tufs_sabor', name: '学生食堂さぼおる', campus: '府中' },
  ],
  ocha: [
    { hallId: 'ocha_marche', name: 'カフェテリア食堂 マルシェ', campus: '大塚', hours: '昼 11:00〜13:30 / 夜 16:30〜18:30' },
  ],
  tmu: [
    { hallId: 'tmu_minamiosawa', name: '南大沢食堂（学生ホール）', campus: '南大沢' },
    { hallId: 'tmu_hino', name: '日野食堂', campus: '日野' },
    { hallId: 'tmu_arakawa', name: '荒川食堂', campus: '荒川' },
  ],
  tsukuba: [
    { hallId: 'tsukuba_1st', name: '第一エリア食堂', campus: '筑波' },
    { hallId: 'tsukuba_2nd', name: '第二エリア食堂', campus: '筑波' },
    { hallId: 'tsukuba_3rd', name: '第三エリア食堂', campus: '筑波' },
    { hallId: 'tsukuba_igaku', name: '医学食堂', campus: '筑波' },
  ],
  nihon: [
    { hallId: 'nihon_campus', name: '各学部キャンパス学生食堂' },
  ],
  toyo: [
    { hallId: 'toyo_hakusan6', name: '6号館地下 学生食堂（白山）', campus: '白山' },
    { hallId: 'toyo_hakusan8', name: '8号館食堂（白山）', campus: '白山' },
    { hallId: 'toyo_akabanedai', name: '赤羽台キャンパス食堂', campus: '赤羽台' },
    { hallId: 'toyo_kawagoe', name: '川越キャンパス食堂', campus: '川越' },
  ],
  komazawa: [
    { hallId: 'komazawa_cless', name: '学生食堂（種月館・学生会館）', campus: '駒沢' },
  ],
  senshu: [
    { hallId: 'senshu_view', name: 'レストラン VIEW（食堂館2F）', campus: '生田', hours: '平日 10:30〜15:00' },
    { hallId: 'senshu_cabin', name: 'CABIN（9号館5F）', campus: '生田', hours: '平日 10:30〜15:00' },
    { hallId: 'senshu_kanda', name: '神田キャンパス学生食堂', campus: '神田' },
  ],
  meijigakuin: [
    { hallId: 'mg_shirokane', name: 'パレットゾーン白金 学生食堂', campus: '白金' },
    { hallId: 'mg_yokohama', name: '横浜キャンパス 学生食堂', campus: '横浜' },
  ],
  teikyo: [
    { hallId: 'teikyo_soratio', name: 'ソラティオキッチン（6F）', campus: '八王子' },
    { hallId: 'teikyo_soyukan', name: '蔦友館食堂', campus: '八王子' },
    { hallId: 'teikyo_godereccio', name: 'カフェテリア ゴデレッチョ', campus: '板橋', hours: '昼 11:00〜14:00 / 夜 17:00〜20:00' },
  ],
  chibatech: [
    { hallId: 'cit_tsudanuma', name: '津田沼キャンパス 学生食堂', campus: '津田沼' },
    { hallId: 'cit_shinnarashino', name: '新習志野キャンパス 学生食堂', campus: '新習志野' },
  ],
  shinshu: [
    { hallId: 'shinshu_azumi', name: 'あづみホール食堂', campus: '松本', hours: '通常 8:15-14:30' },
    { hallId: 'shinshu_asahi', name: '旭会館食堂', campus: '松本', hours: '昼 11:30-14:00 / 夜 16:30-19:30' },
    { hallId: 'shinshu_nagano', name: '長野（工学・教育）食堂', campus: '長野' },
    { hallId: 'shinshu_ueda', name: '上田（繊維）食堂', campus: '上田' },
    { hallId: 'shinshu_ina', name: '伊那（農学）食堂', campus: '伊那' },
  ],
  kyotosangyo: [
    { hallId: 'ksu_libra', name: '並楽館（リブラ）学生食堂', campus: '神山' },
    { hallId: 'ksu_fuji', name: '雄飛館・真理館 学生食堂', campus: '神山' },
  ],
  fukuoka: [
    { hallId: 'fukuoka_1st', name: '第一食堂（学而会館1F）', campus: '七隈' },
    { hallId: 'fukuoka_2nd', name: '第二食堂（学而会館2F）', campus: '七隈' },
    { hallId: 'fukuoka_taiyo', name: 'お肉の太陽 福大食堂', campus: '七隈' },
    { hallId: 'fukuoka_sky', name: 'スカイラウンジ（文系センター棟16F）', campus: '七隈' },
  ],
};

/** Parses `https://west2-univ.jp/sp/detail.php?t=<shopId>&c=<itemId>` for kcal & allergens. */
export function parseWest2DetailHtml(html: string): { kcal: number | null; allergens?: string[] } {
  const kcalMatch = html.match(
    /<strong>\s*エネルギー\s*<\/strong>[\s\S]{0,240}?<span[^>]*class=["'][^"']*price[^"']*["'][^>]*>([\s\S]*?)<\/span>/i
  );
  const kcalText = decodeHtmlText(kcalMatch?.[1] ?? '');
  const kcalNumMatch = kcalText.match(/(\d+)\s*kcal/i);
  const kcal = kcalNumMatch ? Number(kcalNumMatch[1]) : null;

  const hasAllergySection = /class=["'][^"']*allergy[^"']*["']|アレルギー物質/i.test(html);
  const iconListRaw = html.match(/<ul[^>]*class=["'][^"']*icon-list[^"']*["'][^>]*>([\s\S]*?)<\/ul>/i)?.[1] ?? '';
  if (!hasAllergySection && !iconListRaw) {
    return { kcal };
  }
  const allergens: string[] = [];
  for (const m of iconListRaw.matchAll(/<li[^>]*class=["'][^"']*icon_([a-z0-9_]+)[^"']*["']/gi)) {
    const mapped = WEST2_ALLERGEN_ICON_MAP[String(m[1] ?? '').toLowerCase()];
    if (mapped && !allergens.includes(mapped)) {
      allergens.push(mapped);
    }
  }
  return { kcal, allergens };
}

/** Parses `https://comenu.jp/<slug>/<shopId>/menu/<itemId>` for kcal & allergens. */
export function parseCoMenuDetailHtml(html: string): { kcal: number | null; allergens?: string[] } {
  const clean = html
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ');
  const kcalMatch = clean.match(/<dt[^>]*>\s*エネルギー\s*<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/i);
  const kcalNumMatch = decodeHtmlText(kcalMatch?.[1] ?? '').match(/(\d+)\s*kcal/i);
  const kcal = kcalNumMatch ? Number(kcalNumMatch[1]) : null;

  const allergyBlock = clean.match(/<h3[^>]*>\s*アレルギー情報\s*<\/h3>([\s\S]{0,3000})/i)?.[1] ?? '';
  if (!allergyBlock) {
    return { kcal };
  }
  const ulRaw = allergyBlock.match(/<ul[^>]*>([\s\S]*?)<\/ul>/i)?.[1] ?? '';
  const allergens: string[] = [];
  for (const img of ulRaw.matchAll(/<img\b[^>]+>/gi)) {
    const tag = img[0] ?? '';
    const alt = decodeHtmlText(tag.match(/\balt=["']([^"']+)["']/i)?.[1] ?? '');
    const iconKey = tag.match(/allergy\/icon\/([a-z0-9_]+)\.png/i)?.[1]?.toLowerCase() ?? '';
    const label = alt || WEST2_ALLERGEN_ICON_MAP[iconKey] || '';
    if (label && !allergens.includes(label)) {
      allergens.push(label);
    }
  }
  return { kcal, allergens };
}

/** Parses `https://west2-univ.jp/sp/index.php?t=<shopId>` SSR HTML into cafeteria notice. */
export function parseWest2CafeteriaHtml(
  html: string,
  sourceUrl: string,
  fallbackLabel: string
): { hallName: string; hours: string; items: CafeteriaMenuItem[] } | null {
  const h1Raw = html.match(/<h1[^>]*id=["']title["'][^>]*>([\s\S]*?)<\/h1>/i)?.[1] ?? '';
  const titleRaw = html.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? '';
  const hallName = decodeHtmlText(h1Raw) || decodeHtmlText(titleRaw) || fallbackLabel;
  const storeInfoRaw = html.match(/<div[^>]*id=["']storeInfo["'][^>]*>([\s\S]*?)<\/div>/i)?.[1] ?? '';
  const hours = decodeHtmlText(storeInfoRaw);

  const items: CafeteriaMenuItem[] = [];
  const itemMatches = [
    ...html.matchAll(/<li>\s*<a[^>]+href=["'](detail\.php\?[^"']+)["'][^>]*>([\s\S]*?)<\/a>\s*<\/li>/gi),
  ];
  for (const m of itemMatches) {
    const relHref = (m[1] ?? '').trim();
    const block = m[2] ?? '';
    const name = decodeHtmlText(block.match(/<h3[^>]*>([\s\S]*?)<\/h3>/i)?.[1] ?? '');
    const price = decodeHtmlText(block.match(/<span[^>]*class=["'][^"']*price[^"']*["'][^>]*>([\s\S]*?)<\/span>/i)?.[1] ?? '');
    if (name && !items.some((it) => it.name === name)) {
      const codeMatch = relHref.match(/[?&]c=([a-zA-Z0-9_-]+)/);
      const detailUrl = resolveSafeUrl(relHref, sourceUrl) ?? undefined;
      items.push({
        ...(codeMatch?.[1] ? { id: codeMatch[1] } : {}),
        name,
        ...(price ? { price } : {}),
        ...(detailUrl ? { detailUrl } : {}),
      });
    }
    if (items.length >= 10) break;
  }

  if (!hours && items.length === 0) return null;
  return { hallName, hours, items };
}

/** Parses `https://comenu.jp/<slug>/<shopId>/menu` SSR HTML into cafeteria menu items. */
export function parseCoMenuHtml(
  html: string,
  fallbackLabel: string,
  baseUrl = 'https://comenu.jp'
): { hallName: string; items: CafeteriaMenuItem[] } | null {
  const rawTitle = decodeHtmlText(html.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? '');
  const hallName =
    rawTitle
      .replace(/^メニュー\s*\|\s*/, '')
      .replace(/\s*\|\s*CoMenu\+?$/i, '')
      .trim() || fallbackLabel;

  const cards = [
    ...html.matchAll(/<a[^>]+href=["'](\/[^"'\/]+\/\d+\/menu\/(\d+))["'][^>]*>([\s\S]*?)<\/a>/gi),
  ];
  const items: CafeteriaMenuItem[] = [];
  for (const card of cards) {
    const relPath = (card[1] ?? '').trim();
    const itemId = (card[2] ?? '').trim();
    const block = card[3] ?? '';
    const alt = decodeHtmlText(block.match(/alt=["']([^"']+)["']/i)?.[1] ?? '');
    const cardText = decodeHtmlText(block);
    const priceMatch = cardText.match(/[¥￥]\s*([0-9,]+)/);
    const price = priceMatch ? `¥${priceMatch[1]}` : '';
    const name = alt || cardText.replace(/[¥￥]\s*[0-9,]+.*$/, '').trim();
    if (name && !items.some((it) => it.name === name)) {
      const detailUrl = resolveSafeUrl(relPath, baseUrl) ?? undefined;
      items.push({
        ...(itemId ? { id: itemId } : {}),
        name,
        ...(price ? { price } : {}),
        ...(detailUrl ? { detailUrl } : {}),
      });
    }
    if (items.length >= 10) break;
  }
  if (items.length === 0) return null;
  return { hallName, items };
}

async function enrichMenuItemsWithDetail<T extends { id?: string; detailUrl?: string; kcal?: number | null; allergens?: string[] }>(
  halls: Array<{ items: T[] }>,
  parser: (html: string) => { kcal: number | null; allergens?: string[] },
  maxFetches = 18
): Promise<void> {
  const uniqueUrls = new Map<string, string>();
  for (const hall of halls) {
    for (const item of hall.items) {
      if (!item.detailUrl) continue;
      const dedupKey = item.id || item.detailUrl;
      if (!uniqueUrls.has(dedupKey)) {
        uniqueUrls.set(dedupKey, item.detailUrl);
      }
      if (uniqueUrls.size >= maxFetches) break;
    }
    if (uniqueUrls.size >= maxFetches) break;
  }

  const entries = Array.from(uniqueUrls.entries());
  const detailMap = new Map<string, { kcal: number | null; allergens?: string[] }>();
  for (let i = 0; i < entries.length; i += 6) {
    const chunk = entries.slice(i, i + 6);
    await Promise.all(
      chunk.map(async ([dedupKey, detailUrl]) => {
        const page = await fetchTextSafe(detailUrl, 4500);
        if (!page) return;
        detailMap.set(dedupKey, parser(page.text));
      })
    );
  }

  for (const hall of halls) {
    for (const item of hall.items) {
      const dedupKey = item.id || item.detailUrl;
      if (!dedupKey) continue;
      const parsed = detailMap.get(dedupKey);
      if (!parsed) continue;
      if (parsed.kcal !== null) item.kcal = parsed.kcal;
      if (Array.isArray(parsed.allergens)) item.allergens = parsed.allergens;
    }
  }
}

async function crawlCafeteriaNotice(
  target: UniversityConvenienceTarget
): Promise<ParsedConvenienceNotice | null> {
  const caf = target.cafeteria;
  if (!caf) return null;

  if (caf.engine === 'west2') {
    const indexPage = await fetchTextSafe(caf.url, 6000);
    const shopEntries: Array<{ hallId: string; shortName: string; fallbackHours: string; url: string }> = [];
    const seenIds = new Set<string>();

    if (indexPage) {
      const shopMatches = [
        ...indexPage.text.matchAll(/href=["']((?:index|menu)\.php\?t=(\d+))["'][^>]*>([\s\S]*?)<\/a>/gi),
      ];
      for (const m of shopMatches) {
        const hallId = String(m[2] ?? '').trim();
        if (!hallId || seenIds.has(hallId)) continue;
        seenIds.add(hallId);
        const inner = m[3] ?? '';
        const shortName = decodeHtmlText(inner.replace(/<span\b[\s\S]*?<\/span>/gi, ' ').replace(/<img[^>]*>/gi, ''));
        const fallbackHours = decodeHtmlText(inner.match(/<span[^>]*>([\s\S]*?)<\/span>/i)?.[1] ?? '');
        const resolved = resolveSafeUrl(`index.php?t=${encodeURIComponent(hallId)}`, indexPage.finalUrl)
          ?? `https://west2-univ.jp/sp/index.php?t=${encodeURIComponent(hallId)}`;
        shopEntries.push({
          hallId,
          shortName: shortName || caf.label,
          fallbackHours,
          url: resolved,
        });
      }
    }

    if (caf.defaultShopId && !seenIds.has(caf.defaultShopId)) {
      shopEntries.unshift({
        hallId: caf.defaultShopId,
        shortName: caf.label,
        fallbackHours: '',
        url: `https://west2-univ.jp/sp/index.php?t=${encodeURIComponent(caf.defaultShopId)}`,
      });
    }

    const collegeEntries = shopEntries.filter((s) => !/中高/.test(s.shortName));
    const prioritized = (collegeEntries.length > 0 ? collegeEntries : shopEntries).slice(0, 8);
    if (caf.defaultShopId) {
      prioritized.sort((a, b) => (a.hallId === caf.defaultShopId ? -1 : b.hallId === caf.defaultShopId ? 1 : 0));
    }

    if (prioritized.length > 0) {
      const hallPages = await Promise.all(
        prioritized.map(async (entry) => ({
          entry,
          page: await fetchTextSafe(entry.url, 5000),
        }))
      );

      const halls: CafeteriaHallSnapshot[] = [];
      for (const { entry, page } of hallPages) {
        if (page) {
          const parsed = parseWest2CafeteriaHtml(page.text, page.finalUrl, entry.shortName);
          if (parsed) {
            const name = entry.shortName !== caf.label ? entry.shortName : parsed.hallName;
            const campus = resolveHallCampusLabel(target.universityId, name);
            halls.push({
              hallId: entry.hallId,
              name,
              ...(campus ? { campus } : {}),
              ...(parsed.hours || entry.fallbackHours ? { hours: parsed.hours || entry.fallbackHours } : {}),
              sourceUrl: page.finalUrl,
              items: parsed.items,
            });
            continue;
          }
        }
        if (entry.fallbackHours) {
          const campus = resolveHallCampusLabel(target.universityId, entry.shortName);
          halls.push({
            hallId: entry.hallId,
            name: entry.shortName,
            ...(campus ? { campus } : {}),
            hours: entry.fallbackHours,
            sourceUrl: entry.url,
            items: [],
          });
        }
      }

      const effectiveHalls: CafeteriaHallSnapshot[] =
        halls.length > 0
          ? halls
          : prioritized.map((entry) => {
              const campus = resolveHallCampusLabel(target.universityId, entry.shortName);
              return {
                hallId: entry.hallId,
                name: entry.shortName,
                ...(campus ? { campus } : {}),
                ...(entry.fallbackHours ? { hours: entry.fallbackHours } : {}),
                sourceUrl: entry.url,
                items: [],
              };
            });

      if (effectiveHalls.length > 0) {
        if (halls.length > 0) {
          await enrichMenuItemsWithDetail(effectiveHalls, parseWest2DetailHtml, 18);
        }
        const primary = effectiveHalls.find((h) => h.items.length > 0) ?? effectiveHalls[0];
        const lines: string[] = [];
        if (primary.hours) lines.push(`営業時間（${primary.name}）: ${primary.hours}`);
        if (primary.items.length > 0) {
          lines.push(
            `本日のおすすめ:\n${primary.items
              .slice(0, 6)
              .map((it) => {
                const kcalPart = typeof it.kcal === 'number' ? `・${it.kcal}kcal` : '';
                return `・${it.name}${it.price ? `（${it.price}${kcalPart}）` : kcalPart ? `（${kcalPart.slice(1)}）` : ''}`;
              })
              .join('\n')}`
          );
        }
        if (effectiveHalls.length > 1) {
          lines.push(`対応食堂 (${effectiveHalls.length}店舗): ${effectiveHalls.map((h) => h.name).join(' / ')}`);
        }
        return {
          prefixKey: '【学食】',
          title: effectiveHalls.length > 1 ? `【学食】${caf.label}（${effectiveHalls.length}店舗）` : `【学食】${primary.name}`,
          body: lines.join('\n\n') || `${caf.label}の営業時間・メニューを確認できます。`,
          sourceUrl: caf.url,
          isImportant: false,
          expiresAtIso: getJstEndOfDayIso(3),
          campusCode: 'cafeteria',
          metadata: {
            version: 2,
            engine: 'west2',
            halls: effectiveHalls,
            syncedAtIso: new Date().toISOString(),
          },
        };
      }
    }
  }

  if (caf.engine === 'comenu' && caf.comenuSlug) {
    const listPage = await fetchTextSafe(caf.url, 6000);
    const shopEntries: Array<{ hallId: string; shortName: string }> = [];
    const seenIds = new Set<string>();

    if (listPage) {
      const links = [
        ...listPage.text.matchAll(
          new RegExp(`href=["']/${caf.comenuSlug}/(\\d+)["'][^>]*>([\\s\\S]*?)<\\/a>`, 'gi')
        ),
      ];
      for (const m of links) {
        const hallId = String(m[1] ?? '').trim();
        if (!hallId || seenIds.has(hallId)) continue;
        seenIds.add(hallId);
        const shortName = decodeHtmlText(m[2] ?? '').replace(/\s*営業時間.*$/, '').trim();
        shopEntries.push({
          hallId,
          shortName: shortName.length >= 2 && shortName.length <= 45 ? shortName : caf.label,
        });
      }
    }

    if (caf.defaultShopId && !seenIds.has(caf.defaultShopId)) {
      shopEntries.unshift({ hallId: caf.defaultShopId, shortName: caf.label });
    }
    if (caf.defaultShopId) {
      shopEntries.sort((a, b) => (a.hallId === caf.defaultShopId ? -1 : b.hallId === caf.defaultShopId ? 1 : 0));
    }

    const prioritized = shopEntries.slice(0, 8);
    if (prioritized.length > 0) {
      const menuPages = await Promise.all(
        prioritized.map(async (entry) => {
          const menuUrl = `https://comenu.jp/${caf.comenuSlug}/${entry.hallId}/menu`;
          return {
            entry,
            menuUrl,
            page: await fetchTextSafe(menuUrl, 5500),
          };
        })
      );

      const halls: CafeteriaHallSnapshot[] = [];
      for (const { entry, menuUrl, page } of menuPages) {
        if (!page) continue;
        const parsed = parseCoMenuHtml(page.text, entry.shortName, 'https://comenu.jp');
        if (!parsed) continue;
        const displayName =
          entry.shortName !== caf.label && entry.shortName.length <= parsed.hallName.length
            ? entry.shortName
            : parsed.hallName;
        const campus = resolveHallCampusLabel(target.universityId, `${displayName} ${parsed.hallName}`);
        halls.push({
          hallId: entry.hallId,
          name: displayName,
          ...(campus ? { campus } : {}),
          sourceUrl: menuUrl,
          items: parsed.items,
        });
      }

      const effectiveHalls: CafeteriaHallSnapshot[] =
        halls.length > 0
          ? halls
          : prioritized.map((entry) => {
              const campus = resolveHallCampusLabel(target.universityId, entry.shortName);
              return {
                hallId: entry.hallId,
                name: entry.shortName,
                ...(campus ? { campus } : {}),
                sourceUrl: `https://comenu.jp/${caf.comenuSlug}/${entry.hallId}/menu`,
                items: [],
              };
            });

      if (effectiveHalls.length > 0) {
        if (halls.length > 0) {
          await enrichMenuItemsWithDetail(effectiveHalls, parseCoMenuDetailHtml, 18);
        }
        const primary = effectiveHalls.find((h) => h.items.length > 0) ?? effectiveHalls[0];
        const lines: string[] = [];
        if (primary.items.length > 0) {
          lines.push(
            `本日の提供メニュー（${primary.name}）:\n${primary.items
              .slice(0, 6)
              .map((it) => {
                const kcalPart = typeof it.kcal === 'number' ? `・${it.kcal}kcal` : '';
                return `・${it.name}${it.price ? `（${it.price}${kcalPart}）` : kcalPart ? `（${kcalPart.slice(1)}）` : ''}`;
              })
              .join('\n')}`
          );
        }
        if (effectiveHalls.length > 1) {
          lines.push(`対象食堂 (${effectiveHalls.length}店舗): ${effectiveHalls.map((h) => h.name).join(' / ')}`);
        }
        return {
          prefixKey: '【学食】',
          title: effectiveHalls.length > 1 ? `【学食】${caf.label}（${effectiveHalls.length}店舗）` : `【学食】${primary.name}`,
          body: lines.join('\n\n') || `${caf.label}の営業時間・メニューは公式案内ページで確認できます。`,
          sourceUrl: caf.url,
          isImportant: false,
          expiresAtIso: getJstEndOfDayIso(3),
          campusCode: 'cafeteria',
          metadata: {
            version: 2,
            engine: 'comenu',
            halls: effectiveHalls,
            syncedAtIso: new Date().toISOString(),
          },
        };
      }
    }
  }

  if (caf.engine === 'tokai_signage') {
    const page = await fetchTextSafe(caf.url, 6000);
    if (page) {
      const halls: CafeteriaHallSnapshot[] = [];
      const seen = new Set<string>();
      const formMatches = [...page.text.matchAll(/<form\b[\s\S]*?<\/form>/gi)];
      for (const fm of formMatches) {
        const block = fm[0];
        const shopId = block.match(/name=["']shop_id["'][^>]*value=["'](\d+)["']/i)?.[1]?.trim() ?? '';
        const rawName = block.match(/name=["']shop_name["'][^>]*value=["']([^"']+)["']/i)?.[1] ?? '';
        const name = decodeHtmlText(rawName);
        if (!shopId || !name || seen.has(shopId)) continue;
        seen.add(shopId);
        const campus = resolveHallCampusLabel(target.universityId, name);
        halls.push({
          hallId: `tokai_${shopId}`,
          name,
          ...(campus ? { campus } : {}),
          sourceUrl: page.finalUrl,
          items: [],
        });
        if (halls.length >= 8) break;
      }
      if (halls.length > 0) {
        return {
          prefixKey: '【学食】',
          title: halls.length > 1 ? `【学食】${caf.label}（${halls.length}店舗）` : `【学食】${halls[0].name}`,
          body: `対象食堂 (${halls.length}店舗): ${halls.map((h) => h.name).join(' / ')}\n\n本日のおすすめメニュー画像は東海生協公式サイネージで確認できます。`,
          sourceUrl: page.finalUrl,
          isImportant: false,
          expiresAtIso: getJstEndOfDayIso(3),
          campusCode: 'cafeteria',
          metadata: {
            version: 2,
            engine: 'tokai_signage',
            halls,
            syncedAtIso: new Date().toISOString(),
          },
        };
      }
    }
    // Fall back to verified university/co-op portal when Tokai signage blocks cloud egress
    const fallbackUrl = caf.fallbackUrl ?? caf.url;
    const fallbackPage = await fetchTextSafe(fallbackUrl, 6000);
    const resolvedUrl = fallbackPage?.finalUrl ?? caf.url;
    const fallbackRoster = VERIFIED_FALLBACK_HALLS[target.universityId];
    const fallbackHalls: CafeteriaHallSnapshot[] =
      fallbackRoster && fallbackRoster.length > 0
        ? fallbackRoster.map((h) => ({
            ...h,
            sourceUrl: resolvedUrl,
            items: [],
          }))
        : [
            {
              hallId: 'main',
              name: caf.label,
              sourceUrl: resolvedUrl,
              items: [],
            },
          ];
    return {
      prefixKey: '【学食】',
      title:
        fallbackHalls.length > 1
          ? `【学食】${caf.label}（${fallbackHalls.length}店舗）`
          : `【学食】${caf.label}`,
      body:
        fallbackHalls.length > 1
          ? `対象食堂 (${fallbackHalls.length}店舗): ${fallbackHalls.map((h) => h.name).join(' / ')}`
          : `${target.shortName}生協食堂の本日のおすすめメニュー・営業時間は公式案内ページで確認できます。`,
      sourceUrl: resolvedUrl,
      isImportant: false,
      expiresAtIso: getJstEndOfDayIso(3),
      campusCode: 'cafeteria',
      metadata: {
        version: 2,
        engine: 'tokai_signage',
        halls: fallbackHalls,
        syncedAtIso: new Date().toISOString(),
      },
    };
  }

  if (caf.engine === 'coop_page') {
    // Specialized rich structured scrapers for universities with live SSR cafeteria menus / hours
    if (target.universityId === 'kyushu') {
      const [monthlyPage, weeklyPage] = await Promise.all([
        fetchTextSafe('https://www.coop.kyushu-u.ac.jp/menu-monthly/', 7000),
        fetchTextSafe('https://www.coop.kyushu-u.ac.jp/set_menu-weekly/', 6000),
      ]);
      if (monthlyPage) {
        const halls = parseKyushuCafeteriaHtml(monthlyPage.text, weeklyPage?.text ?? null, monthlyPage.finalUrl);
        if (halls.length > 0) {
          const primary = halls[0];
          const lines = [
            `今週の提供メニュー（${primary.name}）:\n${primary.items
              .slice(0, 6)
              .map((it) => `・${it.name}`)
              .join('\n')}`,
            `対象食堂 (${halls.length}店舗): ${halls.map((h) => h.name).join(' / ')}`,
          ];
          return {
            prefixKey: '【学食】',
            title: `【学食】${caf.label}（${halls.length}店舗）`,
            body: lines.join('\n\n'),
            sourceUrl: monthlyPage.finalUrl,
            isImportant: false,
            expiresAtIso: getJstEndOfDayIso(3),
            campusCode: 'cafeteria',
            metadata: {
              version: 2,
              engine: 'coop_page',
              halls,
              syncedAtIso: new Date().toISOString(),
            },
          };
        }
      }
    }

    if (target.universityId === 'aogaku') {
      const page = await fetchTextSafe(caf.url, 6500);
      if (page) {
        const halls = parseAogakuCafeteriaHtml(page.text, page.finalUrl);
        if (halls.length > 0) {
          const primary = halls[0];
          const lines: string[] = [];
          if (primary.hours) lines.push(`営業時間（${primary.name}）: ${primary.hours}`);
          if (primary.items.length > 0) {
            lines.push(
              `おすすめメニュー:\n${primary.items
                .map((it) => `・${it.name}${it.price ? `（${it.price}）` : ''}`)
                .join('\n')}`
            );
          }
          return {
            prefixKey: '【学食】',
            title: `【学食】${caf.label}（${halls.length}店舗）`,
            body: lines.join('\n\n'),
            sourceUrl: page.finalUrl,
            isImportant: false,
            expiresAtIso: getJstEndOfDayIso(3),
            campusCode: 'cafeteria',
            metadata: {
              version: 2,
              engine: 'coop_page',
              halls,
              syncedAtIso: new Date().toISOString(),
            },
          };
        }
      }
    }

    if (target.universityId === 'tus') {
      const page = await fetchTextSafe(caf.url, 6500);
      if (page) {
        const halls = parseTusCafeteriaHtml(page.text, page.finalUrl);
        if (halls.length > 0) {
          const primary = halls[0];
          const lines: string[] = [];
          if (primary.hours) lines.push(`営業時間（${primary.name}）: ${primary.hours}`);
          if (primary.items.length > 0) {
            lines.push(`人気メニュー:\n${primary.items.slice(0, 5).map((it) => `・${it.name}`).join('\n')}`);
          }
          return {
            prefixKey: '【学食】',
            title: `【学食】${caf.label}（${halls.length}店舗）`,
            body: lines.join('\n\n'),
            sourceUrl: page.finalUrl,
            isImportant: false,
            expiresAtIso: getJstEndOfDayIso(3),
            campusCode: 'cafeteria',
            metadata: {
              version: 2,
              engine: 'coop_page',
              halls,
              syncedAtIso: new Date().toISOString(),
            },
          };
        }
      }
    }

    if (target.universityId === 'kansai') {
      const page = await fetchTextSafe('https://www.kandai.ne.jp/food/shop.html', 6500);
      if (page) {
        const halls = parseKandaiCafeteriaHtml(page.text, page.finalUrl);
        if (halls.length > 0) {
          const primary = halls[0];
          const lines: string[] = [];
          if (primary.items.length > 0) {
            lines.push(`定番・おすすめメニュー（${primary.name}）:\n${primary.items.slice(0, 6).map((it) => `・${it.name}`).join('\n')}`);
          }
          lines.push(`対象食堂 (${halls.length}店舗): ${halls.map((h) => h.name).join(' / ')}`);
          return {
            prefixKey: '【学食】',
            title: `【学食】${caf.label}（${halls.length}店舗）`,
            body: lines.join('\n\n'),
            sourceUrl: page.finalUrl,
            isImportant: false,
            expiresAtIso: getJstEndOfDayIso(3),
            campusCode: 'cafeteria',
            metadata: {
              version: 2,
              engine: 'coop_page',
              halls,
              syncedAtIso: new Date().toISOString(),
            },
          };
        }
      }
    }

    if (target.universityId === 'okayama' || target.universityId === 'hiroshima') {
      const vsignUrl =
        target.universityId === 'okayama'
          ? 'https://vsign.jp/okadai/maruco/shops'
          : 'https://vsign.jp/hiroshima/maruco/shops';
      const vsignPage = await fetchTextSafe(vsignUrl, 7000);
      if (vsignPage) {
        const halls = parseVsignShopsHtml(vsignPage.text, target.universityId, vsignPage.finalUrl);
        if (halls.length > 0) {
          const lines = halls
            .slice(0, 6)
            .map((h) => `・${h.name}${h.hours ? `（${h.hours}）` : ''}`);
          return {
            prefixKey: '【学食】',
            title: `【学食】${caf.label}（${halls.length}店舗）`,
            body: `本日の食堂営業時間:\n${lines.join('\n')}`,
            sourceUrl: vsignPage.finalUrl,
            isImportant: false,
            expiresAtIso: getJstEndOfDayIso(3),
            campusCode: 'cafeteria',
            metadata: {
              version: 2,
              engine: 'coop_page',
              halls,
              syncedAtIso: new Date().toISOString(),
            },
          };
        }
      }
    }

    const coopPage = await fetchTextSafe(caf.url, 6000);
    const resolvedUrl = coopPage?.finalUrl ?? caf.url;
    let parsedHours = '';
    const highlights: string[] = [];
    if (coopPage) {
      const cleanHtml = coopPage.text
        .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style\b[\s\S]*?<\/style>/gi, ' ');
      const plainText = decodeHtmlText(cleanHtml);
      const hoursMatch = plainText.match(
        /(?:食堂|カフェ|ショップ|営業)[^。]{0,24}?(\d{1,2}[:：]\d{2}\s*[〜~\-～]\s*\d{1,2}[:：]\d{2})/
      );
      parsedHours = hoursMatch?.[1]?.replace(/\s+/g, '') ?? '';
      const anchors = [...cleanHtml.matchAll(/<a\b[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)];
      const NOISE_RE = /(就職|求人|採用|キャリア|入試|奨学金|オープンキャンパス|卒業生|企業・研究者|メディア・取材|資料請求)/;
      for (const a of anchors) {
        const txt = decodeHtmlText(a[2] ?? '');
        if (
          txt.length >= 6 &&
          txt.length <= 90 &&
          /(食堂|メニュー|営業|弁当|カフェ|フェア|ミール|ランチ)/.test(txt) &&
          !NOISE_RE.test(txt) &&
          !highlights.includes(txt)
        ) {
          highlights.push(txt);
        }
        if (highlights.length >= 4) break;
      }
    }

    const fallbackRoster = VERIFIED_FALLBACK_HALLS[target.universityId];
    const halls: CafeteriaHallSnapshot[] =
      fallbackRoster && fallbackRoster.length > 0
        ? fallbackRoster.map((h) => ({
            ...h,
            ...(!h.hours && parsedHours ? { hours: parsedHours } : {}),
            sourceUrl: resolvedUrl,
            items: [],
          }))
        : [
            {
              hallId: 'main',
              name: caf.label,
              ...(parsedHours ? { hours: parsedHours } : {}),
              sourceUrl: resolvedUrl,
              items: [],
            },
          ];

    const bodyParts: string[] = [];
    if (parsedHours) bodyParts.push(`営業時間目安: ${parsedHours}`);
    if (highlights.length > 0) {
      bodyParts.push(`生協食堂の最新案内:\n${highlights.map((h) => `・${h}`).join('\n')}`);
    } else if (halls.length > 1) {
      bodyParts.push(`対象食堂 (${halls.length}店舗): ${halls.map((h) => h.name).join(' / ')}`);
    } else {
      const uniDisplay = target.shortName.endsWith('大') ? target.shortName : `${target.shortName}大学`;
      bodyParts.push(`${uniDisplay}の食堂営業時間・メニューは公式案内ページで確認できます。`);
    }
    return {
      prefixKey: '【学食】',
      title: halls.length > 1 ? `【学食】${caf.label}（${halls.length}店舗）` : `【学食】${caf.label}`,
      body: bodyParts.join('\n\n'),
      sourceUrl: resolvedUrl,
      isImportant: false,
      expiresAtIso: getJstEndOfDayIso(3),
      campusCode: 'cafeteria',
      metadata: {
        version: 2,
        engine: 'coop_page',
        halls,
        syncedAtIso: new Date().toISOString(),
      },
    };
  }

  return null;
}

function discoverConvenienceLinks(
  html: string,
  baseUrl: string
): { calendarUrl?: string; shuttleUrl?: string; libraryUrl?: string; cafeteriaUrl?: string } {
  const clean = html
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ');
  const anchors = [...clean.matchAll(/<a\b[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)];
  const out: { calendarUrl?: string; shuttleUrl?: string; libraryUrl?: string; cafeteriaUrl?: string } = {};

  for (const a of anchors) {
    const href = (a[1] ?? '').trim();
    if (!href || href.startsWith('#') || href.startsWith('javascript:') || href.startsWith('mailto:')) continue;
    const text = decodeHtmlText(a[2] ?? '');
    const combo = `${text} ${href}`;
    const resolved = resolveSafeUrl(href, baseUrl);
    if (!resolved) continue;

    if (!out.calendarUrl && /(学年暦|学事予定|学事暦|年間スケジュール|academic[_-]?calendar)/i.test(combo)) {
      out.calendarUrl = resolved;
    }
    if (!out.shuttleUrl && /(シャトルバス|連絡バス|学内バス|循環バス|バス運行|交通アクセス|accessmap|\/access\/)/i.test(combo)) {
      out.shuttleUrl = resolved;
    }
    if (!out.libraryUrl && /(附属図書館|大学図書館|^図書館$|\/library\/)/i.test(combo)) {
      out.libraryUrl = resolved;
    }
    if (!out.cafeteriaUrl && /(west2-univ\.jp|comenu\.jp|gakushoku\.coop|生協.*食堂|学食メニュー)/i.test(combo)) {
      out.cafeteriaUrl = resolved;
    }
  }
  return out;
}

function extractCalendarNotice(
  html: string,
  sourceUrl: string,
  shortName: string
): ParsedConvenienceNotice | null {
  const clean = html
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ');

  const lines: string[] = [];
  const rowMatches = [...clean.matchAll(/<(?:tr|li|p|a)\b[^>]*>([\s\S]*?)<\/(?:tr|li|p|a)>/gi)];
  for (const m of rowMatches) {
    const txt = decodeHtmlText(m[1] ?? '');
    if (txt.length < 8 || txt.length > 130) continue;
    const hasDateOrYear = /(?:\d{4}年度?|\d{1,2}月\d{1,2}日|\d{1,2}\/\d{1,2})/.test(txt);
    const hasCalendarEvent = /(学年暦|授業開始|授業期間|定期試験|補講|休校|休業|履修|卒業|入学|祝日授業|集中講義|クォーター)/.test(txt);
    if (hasDateOrYear && hasCalendarEvent && !lines.includes(txt)) {
      lines.push(txt);
    }
    if (lines.length >= 6) break;
  }

  if (lines.length === 0) return null;
  const firstImportant = isAcademicNoticePushWorthy(`【学年暦】${lines[0]}`, lines.join(' '));
  return {
    prefixKey: '【学年暦】',
    title: `【学年暦】${shortName} 学事スケジュール・日程案内`,
    body: lines.map((l) => `・${l}`).join('\n'),
    sourceUrl,
    isImportant: firstImportant,
    expiresAtIso: getJstEndOfDayIso(14),
    campusCode: 'academic_calendar',
    calendarLines: lines,
  };
}

function extractShuttleNotice(
  html: string | null,
  sourceUrl: string,
  target: UniversityConvenienceTarget
): ParsedConvenienceNotice | null {
  const shuttle = target.shuttle;
  const mode = getJstScheduleModeLabel();

  const alertLines: string[] = [];
  if (html) {
    const clean = html
      .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style\b[\s\S]*?<\/style>/gi, ' ');
    const candidates = [...clean.matchAll(/<(?:a|li|p|tr)\b[^>]*>([\s\S]*?)<\/(?:a|li|p|tr)>/gi)];
    for (const c of candidates) {
      const txt = decodeHtmlText(c[1] ?? '');
      if (txt.length < 10 || txt.length > 140) continue;
      if (/(シャトルバス|連絡バス|学内バス|循環バス|スクールバス|臨時ダイヤ|運休|時刻表改正|減便|発車時刻)/.test(txt)) {
        if (!alertLines.includes(txt)) alertLines.push(txt);
      }
      if (alertLines.length >= 4) break;
    }
  }

  if (!shuttle?.hasDedicatedShuttle && alertLines.length === 0) {
    return null;
  }

  const hasDisruption = alertLines.some((l) => /(運休|運行見合わせ|臨時ダイヤ|減便)/.test(l));
  const label = shuttle?.label ?? `${target.shortName} シャトル・アクセスバス`;
  const lines = [
    `本日の運行区分目安: ${mode}`,
    ...(shuttle?.summary ? [`対象路線: ${shuttle.summary}`] : []),
    ...(alertLines.length > 0 ? [`公式バス案内:\n${alertLines.map((l) => `・${l}`).join('\n')}`] : []),
  ];

  return {
    prefixKey: '【シャトルバス】',
    title: hasDisruption ? `【シャトルバス】${label}（臨時・運休情報あり）` : `【シャトルバス】${label}（${mode}）`,
    body: lines.join('\n\n'),
    sourceUrl,
    isImportant: hasDisruption,
    expiresAtIso: getJstEndOfDayIso(hasDisruption ? 3 : 0),
    campusCode: 'shuttle',
  };
}

function extractLibraryOrLifeNotices(
  html: string,
  baseUrl: string,
  shortName: string,
  kind: 'library' | 'feed'
): ParsedConvenienceNotice | null {
  const clean = html
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ');
  const lines: string[] = [];
  let pickedUrl = baseUrl;

  const matches = [...clean.matchAll(/<a\b[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)];
  for (const m of matches) {
    const txt = decodeHtmlText(m[2] ?? '');
    if (txt.length < 10 || txt.length > 140) continue;
    const isMatch =
      kind === 'library'
        ? /(開館|休館|開室|カレンダー|利用時間|図書館|テスト期|延長開館)/.test(txt)
        : /(図書館|開館時間|証明書|健康診断|奨学金|学生生活|食堂|シャトルバス)/.test(txt);
    if (isMatch && !lines.includes(txt)) {
      lines.push(txt);
      if (lines.length === 1) {
        pickedUrl = resolveSafeUrl(m[1] ?? '', baseUrl) ?? baseUrl;
      }
    }
    if (lines.length >= 4) break;
  }

  if (lines.length === 0) return null;
  if (kind === 'library') {
    return {
      prefixKey: '【図書館】',
      title: `【図書館】${shortName} 図書館 開館・利用案内`,
      body: lines.map((l) => `・${l}`).join('\n'),
      sourceUrl: pickedUrl,
      isImportant: false,
      expiresAtIso: getJstEndOfDayIso(7),
      campusCode: 'campus_life',
    };
  }
  return {
    prefixKey: '【学生生活】',
    title: `【学生生活】${lines[0].slice(0, 80)}`,
    body: lines.map((l) => `・${l}`).join('\n'),
    sourceUrl: pickedUrl,
    isImportant: false,
    expiresAtIso: getJstEndOfDayIso(7),
    campusCode: 'campus_life',
  };
}

export function buildPersonalCafeteriaPushDraft(params: {
  todayJst: string;
  universityId: string;
  defaultTitle: string;
  defaultBody: string;
  defaultSourceRef: string;
  halls: CafeteriaHallSnapshot[];
  rawCafeteriaPrefs: unknown;
}): { title: string; body: string; sourceRef: string } {
  const { todayJst, universityId, defaultTitle, defaultBody, defaultSourceRef, halls, rawCafeteriaPrefs } = params;
  if (!rawCafeteriaPrefs || typeof rawCafeteriaPrefs !== 'object' || halls.length === 0) {
    return { title: defaultTitle, body: defaultBody, sourceRef: defaultSourceRef };
  }
  const obj = rawCafeteriaPrefs as Record<string, unknown>;
  const hallIds = Array.isArray(obj.hallIds)
    ? obj.hallIds.map((x) => String(x || '').trim()).filter(Boolean)
    : [];
  const favoriteKeywords = Array.isArray(obj.favoriteKeywords)
    ? obj.favoriteKeywords
        .map((x) => String(x || '').trim())
        .filter(Boolean)
        .map((raw) => ({ raw, norm: normalizeMatchText(raw) }))
        .filter((k) => k.norm.length > 0)
    : [];

  const matchedHalls = hallIds.length > 0 ? halls.filter((h) => hallIds.includes(h.hallId)) : halls;
  const effectiveHalls = matchedHalls.length > 0 ? matchedHalls : halls;

  if (favoriteKeywords.length > 0) {
    const hits: Array<{ hallName: string; campus?: string; itemName: string; price?: string }> = [];
    const seen = new Set<string>();
    for (const hall of effectiveHalls) {
      for (const dish of hall.items) {
        const normDish = normalizeMatchText(dish.name);
        if (!favoriteKeywords.some((k) => normDish.includes(k.norm))) continue;
        const dedupKey = `${hall.hallId}:${normDish}`;
        if (seen.has(dedupKey)) continue;
        seen.add(dedupKey);
        hits.push({ hallName: hall.name, campus: hall.campus, itemName: dish.name, price: dish.price });
      }
    }
    if (hits.length > 0) {
      const first = hits[0];
      const campusTag = first.campus ? `(${first.campus})` : '';
      const extraCount = hits.length > 1 ? `ほか${hits.length - 1}品が` : 'が';
      const body = `「${first.itemName}」${first.price ? `(${first.price})` : ''}（${first.hallName}${campusTag}）${extraCount}本日提供中です`.slice(0, 120);
      const favSig = hits.map((h) => h.itemName).join('|').slice(0, 48);
      return {
        title: '❤️ 推し学食メニューが登場！',
        body,
        sourceRef: `conv_caf_fav_${todayJst}_${universityId}_${Array.from(favSig).reduce((acc, c) => ((acc * 31 + c.charCodeAt(0)) >>> 0), 7).toString(36)}`,
      };
    }
  }

  if (hallIds.length > 0 && matchedHalls.length > 0) {
    const primary = matchedHalls[0];
    const campusLabel = primary.campus ? `[${primary.campus}] ` : '';
    const menuPreview = primary.items
      .slice(0, 3)
      .map((it) => `${it.name}${it.price ? `(${it.price})` : ''}`)
      .join(' / ');
    const customBody = `${campusLabel}${primary.name}${primary.hours ? `（${primary.hours}）` : ''}${menuPreview ? `: ${menuPreview}` : ''}`
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 120);
    if (customBody) {
      return {
        title: `🍽️ ${primary.name}の本日メニュー`,
        body: customBody,
        sourceRef: defaultSourceRef,
      };
    }
  }

  return { title: defaultTitle, body: defaultBody, sourceRef: defaultSourceRef };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: BASE_CORS_HEADERS });
  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'Method not allowed' }, 405);
  }

  const auth = await verifyInternalAdminAuth(req);
  if (!auth.ok) {
    return jsonResponse({ ok: false, code: 'UNAUTHORIZED', error: 'Unauthorized' }, 401);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const internalCronSecret = Deno.env.get('INTERNAL_CRON_SECRET') ?? '';
    const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });

    const body = (await req.json().catch(() => ({}))) as { batch?: number | string; universityIds?: string[] };
    const requestedIds = Array.isArray(body?.universityIds)
      ? new Set(body.universityIds.map((x) => String(x).trim().toLowerCase()).filter(Boolean))
      : null;

    let targets = requestedIds
      ? DEFAULT_TARGETS.filter((t) => requestedIds.has(t.universityId))
      : DEFAULT_TARGETS;

    const batchNo = Number(body?.batch);
    if (!requestedIds && (batchNo === 1 || batchNo === 2)) {
      const half = Math.ceil(targets.length / 2);
      targets = batchNo === 1 ? targets.slice(0, half) : targets.slice(half);
    }

    const startedAt = Date.now();
    const DEADLINE_MS = 115_000;
    const todayJst = getJstDateString();
    const nowIso = new Date().toISOString();

    let processedUniversities = 0;
    let skippedByDeadline = 0;
    let insertedNotices = 0;
    let cafeteriaNotices = 0;
    let calendarNotices = 0;
    let shuttleNotices = 0;
    let libraryLifeNotices = 0;
    let fannedOutNotifications = 0;
    let pushNotificationsAttempted = 0;
    let pushNotificationsSent = 0;
    let errorsCount = 0;

    const processUniversity = async (target: UniversityConvenienceTarget) => {
      if (Date.now() - startedAt > DEADLINE_MS) {
        skippedByDeadline += 1;
        return;
      }

      const collected: ParsedConvenienceNotice[] = [];

      // 1. Fetch official root/news page to dynamically discover missing calendar/shuttle/library links
      const rootPage =
        (await fetchTextSafe(target.officialRootUrl, 6000)) ??
        (target.newsFeedUrl !== target.officialRootUrl
          ? await fetchTextSafe(target.newsFeedUrl, 6000)
          : null);
      const discovered = rootPage
        ? discoverConvenienceLinks(rootPage.text, rootPage.finalUrl)
        : {};

      // 2. Cafeteria Menu / Hours
      const effectiveTarget: UniversityConvenienceTarget =
        !target.cafeteria && discovered.cafeteriaUrl
          ? {
              ...target,
              cafeteria: {
                engine: discovered.cafeteriaUrl.includes('west2-univ.jp')
                  ? 'west2'
                  : discovered.cafeteriaUrl.includes('comenu.jp')
                    ? 'comenu'
                    : 'coop_page',
                url: discovered.cafeteriaUrl,
                label: `${target.shortName} 生協食堂`,
              },
            }
          : target;

      const [cafNotice, calPage, shuttlePage, libPage] = await Promise.all([
        crawlCafeteriaNotice(effectiveTarget),
        (() => {
          const calUrl = target.calendarUrl ?? discovered.calendarUrl;
          return calUrl && calUrl !== rootPage?.finalUrl ? fetchTextSafe(calUrl, 6000) : Promise.resolve(rootPage);
        })(),
        (() => {
          const busUrl = target.shuttle?.url ?? discovered.shuttleUrl;
          if (!busUrl) return Promise.resolve(null);
          return busUrl !== rootPage?.finalUrl ? fetchTextSafe(busUrl, 6000) : Promise.resolve(rootPage);
        })(),
        (() => {
          const libUrl = target.libraryUrl ?? discovered.libraryUrl;
          return libUrl ? fetchTextSafe(libUrl, 5500) : Promise.resolve(null);
        })(),
      ]);

      if (cafNotice) collected.push(cafNotice);

      if (calPage) {
        const calNotice = extractCalendarNotice(calPage.text, calPage.finalUrl, target.shortName);
        if (calNotice) collected.push(calNotice);
      }

      const shuttleUrl = target.shuttle?.url ?? discovered.shuttleUrl ?? target.officialRootUrl;
      const shuttleNotice = extractShuttleNotice(shuttlePage?.text ?? null, shuttlePage?.finalUrl ?? shuttleUrl, target);
      if (shuttleNotice) collected.push(shuttleNotice);

      if (libPage) {
        const libNotice = extractLibraryOrLifeNotices(libPage.text, libPage.finalUrl, target.shortName, 'library');
        if (libNotice) collected.push(libNotice);
      } else if (rootPage) {
        const lifeNotice = extractLibraryOrLifeNotices(rootPage.text, rootPage.finalUrl, target.shortName, 'feed');
        if (lifeNotice) collected.push(lifeNotice);
      }

      processedUniversities += 1;
      if (collected.length === 0) return;

      // Remove expired convenience rows for this university so the 20-item feed stays fresh
      await admin
        .from('university_notices')
        .delete()
        .eq('university_id', target.universityId)
        .eq('category', 'university')
        .lt('expires_at', nowIso);

      // Preload users at this university so we can fan out opted-in convenience pushes
      const uniUsers: Array<{ id: string; pushEnabled: boolean; appPrefs: Record<string, unknown> | null }> = [];
      const USER_PAGE = 500;
      for (let offset = 0; offset < 20_000; offset += USER_PAGE) {
        const { data: userRows, error: userErr } = await admin
          .from('users')
          .select('id, push_enabled, app_prefs')
          .eq('university_id', target.universityId)
          .range(offset, offset + USER_PAGE - 1);
        if (userErr || !userRows || userRows.length === 0) break;
        for (const u of userRows as Array<{ id: string; push_enabled?: boolean | null; app_prefs?: Record<string, unknown> | null }>) {
          if (u.id) {
            uniUsers.push({
              id: String(u.id),
              pushEnabled: u.push_enabled !== false,
              appPrefs: u.app_prefs && typeof u.app_prefs === 'object' ? u.app_prefs : null,
            });
          }
        }
        if (userRows.length < USER_PAGE) break;
      }

      const resolveConveniencePushMeta = async (
        item: ParsedConvenienceNotice
      ): Promise<{
        pushKind: NoticePushKind;
        noticeKind: string;
        prefKey: string;
        pushTitle: string;
        pushBodyOverride?: string;
        sourceRef: string;
        ddayAlert: AcademicCalendarDdayAlert | null;
      }> => {
        const cleanTitle = sanitizeDbText(item.title).slice(0, 120);
        const cleanBody = sanitizeDbText(item.body).slice(0, 300);
        const contentHash = (await sha256Hex(`${cleanTitle}\n${cleanBody}`)).slice(0, 16);
        if (item.prefixKey === '【学食】') {
          return {
            pushKind: 'cafeteria_notice',
            noticeKind: 'cafeteria',
            prefKey: 'cafeteria',
            pushTitle: '🍽️ 今日の学食メニュー',
            sourceRef: `conv_caf_${todayJst}_${target.universityId}`,
            ddayAlert: null,
          };
        }
        if (item.prefixKey === '【学年暦】') {
          const ddayAlert = extractAcademicCalendarDdayAlert(item.calendarLines ?? item.body.split('\n'));
          return {
            pushKind: 'calendar_notice',
            noticeKind: 'academic_calendar',
            prefKey: 'academicCalendar',
            pushTitle: ddayAlert ? ddayAlert.pushTitle : '📅 学事予定のお知らせ',
            ...(ddayAlert ? { pushBodyOverride: ddayAlert.summaryLine } : {}),
            sourceRef: ddayAlert
              ? `conv_cal_${target.universityId}_${ddayAlert.sourceRefKey}`
              : `conv_cal_${target.universityId}_${contentHash}`,
            ddayAlert,
          };
        }
        if (item.prefixKey === '【シャトルバス】') {
          return {
            pushKind: 'shuttle_notice',
            noticeKind: 'shuttle',
            prefKey: 'shuttle',
            pushTitle: item.isImportant ? '🚌 シャトルバス臨時・運休情報' : '🚌 シャトルバス運行情報',
            sourceRef: `conv_shu_${todayJst}_${target.universityId}_${item.isImportant ? contentHash : 'daily'}`,
            ddayAlert: null,
          };
        }
        return {
          pushKind: 'campus_life_notice',
          noticeKind: 'campus_life',
          prefKey: 'campusLife',
          pushTitle: item.prefixKey === '【図書館】' ? '📚 図書館のお知らせ' : '🏫 キャンパス重要案内',
          sourceRef: `conv_life_${target.universityId}_${contentHash}`,
          ddayAlert: null,
        };
      };

      for (const item of collected) {
        // Replace any previous notice of the same convenience slot prefix to avoid daily duplicates
        await admin
          .from('university_notices')
          .delete()
          .eq('university_id', target.universityId)
          .eq('category', 'university')
          .like('title', `${item.prefixKey}%`);

        const cleanTitle = sanitizeDbText(item.title).slice(0, 220);
        const cleanBody = sanitizeDbText(item.body).slice(0, 2000);
        const baseNoticeRow = {
          university_id: target.universityId,
          category: 'university',
          is_important: item.isImportant,
          title: cleanTitle,
          body: cleanBody,
          source_url: sanitizeDbText(item.sourceUrl),
          campus_code: item.campusCode,
          expires_at: item.expiresAtIso,
        };
        let { error } = await admin.from('university_notices').insert({
          ...baseNoticeRow,
          ...(item.metadata ? { metadata: item.metadata } : {}),
        });
        if (error && /metadata/i.test(String(error.message || ''))) {
          const retry = await admin.from('university_notices').insert(baseNoticeRow);
          error = retry.error;
        }

        if (error) {
          errorsCount += 1;
        } else {
          insertedNotices += 1;
          if (item.prefixKey === '【学食】') cafeteriaNotices += 1;
          else if (item.prefixKey === '【学年暦】') calendarNotices += 1;
          else if (item.prefixKey === '【シャトルバス】') shuttleNotices += 1;
          else libraryLifeNotices += 1;

          if (uniUsers.length > 0 && Date.now() - startedAt < DEADLINE_MS) {
            const meta = await resolveConveniencePushMeta(item);
            const pushPolicy = shouldDispatchConveniencePush({
              prefixKey: item.prefixKey,
              title: cleanTitle,
              body: cleanBody,
              isImportant: item.isImportant,
              hasDdayCalendarAlert: Boolean(meta.ddayAlert),
            });
            if (!pushPolicy.shouldPush) {
              continue;
            }
            const cafeteriaHalls =
              item.prefixKey === '【学食】' &&
              item.metadata &&
              Array.isArray((item.metadata as { halls?: unknown }).halls)
                ? ((item.metadata as { halls: CafeteriaHallSnapshot[] }).halls)
                : [];
            const pushBody =
              item.prefixKey === '【学食】'
                ? formatCafeteriaDefaultBody(
                    cafeteriaHalls,
                    meta.pushBodyOverride || cleanBody || cleanTitle
                  )
                : truncatePushCopy(
                    meta.pushBodyOverride || cleanBody || cleanTitle,
                    90
                  );
            const notifRows = uniUsers
              .filter((u) => {
                if (!u.pushEnabled) return false;
                const convPrefs = u.appPrefs?.convenienceNoticePush as Record<string, unknown> | undefined;
                if (!convPrefs || typeof convPrefs !== 'object') return true;
                if (meta.prefKey === 'academicCalendar') {
                  return convPrefs.academicCalendar !== false && convPrefs.academic_calendar !== false;
                }
                if (meta.prefKey === 'campusLife') {
                  return convPrefs.campusLife !== false && convPrefs.campus_life !== false;
                }
                return convPrefs[meta.prefKey] !== false;
              })
              .map((u) => {
                if (item.prefixKey === '【学食】' && cafeteriaHalls.length > 0) {
                  const personal = buildPersonalCafeteriaPushDraft({
                    todayJst,
                    universityId: target.universityId,
                    defaultTitle: meta.pushTitle,
                    defaultBody: pushBody,
                    defaultSourceRef: meta.sourceRef,
                    halls: cafeteriaHalls,
                    rawCafeteriaPrefs: u.appPrefs?.cafeteriaPrefs,
                  });
                  return {
                    user_id: u.id,
                    kind: 'system',
                    title: personal.title,
                    body: personal.body,
                    target_tab: 0,
                    source_ref: personal.sourceRef,
                    extra_data: { noticeKind: meta.noticeKind },
                  };
                }
                return {
                  user_id: u.id,
                  kind: 'system',
                  title: meta.pushTitle,
                  body: pushBody,
                  target_tab: 0,
                  source_ref: meta.sourceRef,
                  extra_data: { noticeKind: meta.noticeKind },
                };
              });

            if (notifRows.length > 0) {
              const dispatchResult = await insertFreshInAppNotificationsAndDispatchPush({
                admin,
                supabaseUrl,
                serviceRoleKey,
                internalCronSecret,
                rows: notifRows,
                pushKind: meta.pushKind,
              });
              fannedOutNotifications += dispatchResult.insertedCount;
              pushNotificationsAttempted += dispatchResult.pushAttempted;
              pushNotificationsSent += dispatchResult.pushSent;
            }
          }
        }
      }
    };

    const queue = [...targets];
    const CONCURRENCY = 6;
    await Promise.all(
      Array.from({ length: CONCURRENCY }, async () => {
        while (queue.length > 0) {
          const next = queue.shift();
          if (!next) break;
          try {
            await processUniversity(next);
          } catch {
            errorsCount += 1;
          }
        }
      })
    );

    return jsonResponse(
      {
        ok: true,
        date: todayJst,
        batch: batchNo === 1 || batchNo === 2 ? batchNo : 'all',
        elapsedMs: Date.now() - startedAt,
        targetsChecked: targets.length,
        processedUniversities,
        skippedByDeadline,
        insertedNotices,
        fannedOutNotifications,
        pushNotificationsAttempted,
        pushNotificationsSent,
        breakdown: {
          cafeteriaNotices,
          calendarNotices,
          shuttleNotices,
          libraryLifeNotices,
        },
        errorsCount,
      },
      200
    );
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err) }, 500);
  }
});
