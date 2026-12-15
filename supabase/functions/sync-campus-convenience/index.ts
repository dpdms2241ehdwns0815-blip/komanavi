// Supabase Edge Function: sync-campus-convenience
// Crawls verified official university co-op cafeterias (west2-univ.jp / CoMenu+ / co-op portals),
// academic calendars (学年暦), campus shuttle/bus pages, and library/campus-life announcements
// across all 55 universities and stores them in `university_notices` with `expires_at`.
// Auth: Requires timing-safe match of SUPABASE_SERVICE_ROLE_KEY (Bearer) or X-Internal-Secret (INTERNAL_CRON_SECRET)
// Deploy: npx supabase functions deploy sync-campus-convenience --no-verify-jwt

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.46.1';
import { isAcademicNoticePushWorthy } from '../_shared/academicNoticeFilter.ts';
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
    engine: 'west2' | 'comenu' | 'coop_page';
    url: string;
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

interface ParsedConvenienceNotice {
  prefixKey: '【学食】' | '【学年暦】' | '【シャトルバス】' | '【図書館】' | '【学生生活】';
  title: string;
  body: string;
  sourceUrl: string;
  isImportant: boolean;
  expiresAtIso: string;
  campusCode: string;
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
      url: 'https://www.kandai.ne.jp/food/index.html',
      label: '関大生協 食堂・カフェ案内',
    },
  },
  {
    universityId: 'kwangaku',
    shortName: '関学',
    officialRootUrl: 'https://www.kwansei.ac.jp/',
    newsFeedUrl: 'https://www.kwansei.ac.jp/news/',
    cafeteria: {
      engine: 'coop_page',
      url: 'https://www.kgcoop.jp/food/',
      label: '関学生協 食堂・フード案内',
    },
    shuttle: {
      url: 'https://www.kwansei.ac.jp/access/',
      hasDedicatedShuttle: true,
      label: '西宮上ケ原 ⇄ 神戸三田シャトルバス',
      summary: '上ケ原・神戸三田キャンパス間シャトルおよび神姫バス案内',
    },
  },
  { universityId: 'kindai', shortName: '近大', officialRootUrl: 'https://www.kindai.ac.jp/', newsFeedUrl: 'https://www.kindai.ac.jp/' },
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
  { universityId: 'kyotosangyo', shortName: '京産', officialRootUrl: 'https://www.kyoto-su.ac.jp/', newsFeedUrl: 'https://www.kyoto-su.ac.jp/news/' },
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
  { universityId: 'isct', shortName: '科学大', officialRootUrl: 'https://www.isct.ac.jp/ja', newsFeedUrl: 'https://www.isct.ac.jp/ja' },
  { universityId: 'hitotsubashi', shortName: '一橋', officialRootUrl: 'https://www.hit-u.ac.jp/', newsFeedUrl: 'https://www.hit-u.ac.jp/news/' },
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
    shuttle: {
      url: 'https://www.meiji.ac.jp/koho/campus_guide/suruga/access.html',
      hasDedicatedShuttle: false,
      label: '駿河台・和泉・生田・中野アクセス',
      summary: '各キャンパス最寄り駅および生田キャンパス周辺バス案内',
    },
    libraryUrl: 'https://www.meiji.ac.jp/koho/institution/library/',
  },
  { universityId: 'aogaku', shortName: '青学', officialRootUrl: 'https://www.aoyama.ac.jp/', newsFeedUrl: 'https://www.aoyama.ac.jp/news/' },
  { universityId: 'rikkyo', shortName: '立教', officialRootUrl: 'https://www.rikkyo.ac.jp/', newsFeedUrl: 'https://www.rikkyo.ac.jp/news/' },
  {
    universityId: 'chuo',
    shortName: '中央',
    officialRootUrl: 'https://www.chuo-u.ac.jp/',
    newsFeedUrl: 'https://www.chuo-u.ac.jp/news/',
    calendarUrl: 'https://www.chuo-u.ac.jp/aboutus/overview/college_calendar/',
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
    shuttle: {
      url: 'https://www.sophia.ac.jp/jpn/aboutsophia/access/',
      hasDedicatedShuttle: false,
      label: '四谷キャンパス アクセス案内',
      summary: 'JR・東京メトロ四ツ谷駅からのアクセス案内',
    },
  },
  { universityId: 'icu', shortName: 'ICU', officialRootUrl: 'https://www.icu.ac.jp/', newsFeedUrl: 'https://www.icu.ac.jp/news/' },
  { universityId: 'tus', shortName: '理科大', officialRootUrl: 'https://www.tus.ac.jp/', newsFeedUrl: 'https://www.tus.ac.jp/today/' },
  { universityId: 'gakushuin', shortName: '学習院', officialRootUrl: 'https://www.univ.gakushuin.ac.jp/', newsFeedUrl: 'https://www.univ.gakushuin.ac.jp/news/' },
  { universityId: 'kokugakuin', shortName: '國學院', officialRootUrl: 'https://www.kokugakuin.ac.jp/', newsFeedUrl: 'https://www.kokugakuin.ac.jp/' },
  { universityId: 'seikei', shortName: '成蹊', officialRootUrl: 'https://www.seikei.ac.jp/university/', newsFeedUrl: 'https://www.seikei.ac.jp/university/news_topics/' },
  { universityId: 'shibaura', shortName: '芝浦工', officialRootUrl: 'https://www.shibaura-it.ac.jp/', newsFeedUrl: 'https://www.shibaura-it.ac.jp/' },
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
  { universityId: 'ynu', shortName: '横国', officialRootUrl: 'https://www.ynu.ac.jp/', newsFeedUrl: 'https://www.ynu.ac.jp/ynu-top/json/headlines/other/ynu.json' },
  { universityId: 'tufs', shortName: '東外大', officialRootUrl: 'https://www.tufs.ac.jp/', newsFeedUrl: 'https://www.tufs.ac.jp/NEWS/' },
  { universityId: 'ocha', shortName: 'お茶大', officialRootUrl: 'https://www.ocha.ac.jp/', newsFeedUrl: 'https://www.ocha.ac.jp/pnews.html' },
  { universityId: 'tmu', shortName: '都立大', officialRootUrl: 'https://www.tmu.ac.jp/', newsFeedUrl: 'https://www.tmu.ac.jp/news/' },
  {
    universityId: 'tsukuba',
    shortName: '筑波',
    officialRootUrl: 'https://www.tsukuba.ac.jp/',
    newsFeedUrl: 'https://www.tsukuba.ac.jp/news/',
    calendarUrl: 'https://www.tsukuba.ac.jp/campuslife/calendar-school/',
    shuttle: {
      url: 'https://www.tsukuba.ac.jp/access/',
      hasDedicatedShuttle: true,
      label: '筑波大学循環バス（右回り・左回り）',
      summary: 'つくばセンター ⇄ 第一〜第三エリア・春日・医学エリア循環バス',
    },
    libraryUrl: 'https://www.tsukuba.ac.jp/about/organization-library/',
  },
  { universityId: 'nihon', shortName: '日大', officialRootUrl: 'https://www.nihon-u.ac.jp/', newsFeedUrl: 'https://www.nihon-u.ac.jp/' },
  { universityId: 'toyo', shortName: '東洋', officialRootUrl: 'https://www.toyo.ac.jp/', newsFeedUrl: 'https://www.toyo.ac.jp/news/feed.xml' },
  { universityId: 'komazawa', shortName: '駒澤', officialRootUrl: 'https://www.komazawa-u.ac.jp/', newsFeedUrl: 'https://www.komazawa-u.ac.jp/news/' },
  { universityId: 'senshu', shortName: '専修', officialRootUrl: 'https://www.senshu-u.ac.jp/', newsFeedUrl: 'https://www.senshu-u.ac.jp/json/nabi00000285.json' },
  { universityId: 'meijigakuin', shortName: '明学', officialRootUrl: 'https://www.meijigakuin.ac.jp/', newsFeedUrl: 'https://www.meijigakuin.ac.jp/news/' },
  { universityId: 'teikyo', shortName: '帝京', officialRootUrl: 'https://www.teikyo-u.ac.jp/', newsFeedUrl: 'https://www.teikyo-u.ac.jp/' },
  { universityId: 'chibatech', shortName: '千葉工', officialRootUrl: 'https://chibatech.ac.jp/', newsFeedUrl: 'https://chibatech.ac.jp/news/' },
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
      url: 'https://www.tohoku.u-coop.or.jp/',
      label: '東北大学生協 食堂・店舗情報',
    },
    shuttle: {
      hasDedicatedShuttle: true,
      label: '青葉山・川内 キャンパスバス',
      summary: '川内 ⇄ 青葉山キャンパス連絡・地下鉄東西線アクセス',
    },
  },
  { universityId: 'tohokugakuin', shortName: '東北学院', officialRootUrl: 'https://www.tohoku-gakuin.ac.jp/', newsFeedUrl: 'https://www.tohoku-gakuin.ac.jp/info/' },
  // 中部・北陸
  {
    universityId: 'nagoya',
    shortName: '名大',
    officialRootUrl: 'https://www.nagoya-u.ac.jp/',
    newsFeedUrl: 'https://www.nagoya-u.ac.jp/',
    cafeteria: {
      engine: 'coop_page',
      url: 'https://www.nucoop.jp/food/',
      label: '名大生協 食堂・弁当情報',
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
  { universityId: 'shinshu', shortName: '信大', officialRootUrl: 'https://www.shinshu-u.ac.jp/', newsFeedUrl: 'https://www.shinshu-u.ac.jp/topics/' },
  { universityId: 'meijo', shortName: '名城', officialRootUrl: 'https://www.meijo-u.ac.jp/', newsFeedUrl: 'https://www.meijo-u.ac.jp/news/' },
  { universityId: 'chukyo', shortName: '中京', officialRootUrl: 'https://www.chukyo-u.ac.jp/', newsFeedUrl: 'https://www.chukyo-u.ac.jp/news/' },
  // 中国・四国
  {
    universityId: 'hiroshima',
    shortName: '広大',
    officialRootUrl: 'https://www.hiroshima-u.ac.jp/',
    newsFeedUrl: 'https://www.hiroshima-u.ac.jp/news',
    cafeteria: {
      engine: 'coop_page',
      url: 'https://www.hucoop.jp/',
      label: '広大生協 食堂・ショップ案内',
    },
    shuttle: {
      url: 'https://www.hiroshima-u.ac.jp/access',
      hasDedicatedShuttle: true,
      label: '西条駅 ⇄ 東広島キャンパス 路線バス',
      summary: 'JR西条駅・東広島駅〜広島大学（東広島キャンパス）路線バス案内',
    },
  },
  { universityId: 'okayama', shortName: '岡大', officialRootUrl: 'https://www.okayama-u.ac.jp/', newsFeedUrl: 'https://www.okayama-u.ac.jp/' },
  // 九州・沖縄
  {
    universityId: 'kyushu',
    shortName: '九大',
    officialRootUrl: 'https://www.kyushu-u.ac.jp/ja/',
    newsFeedUrl: 'https://www.kyushu-u.ac.jp/ja/notices/',
    calendarUrl: 'https://www.kyushu-u.ac.jp/ja/faculty/schedule/',
    cafeteria: {
      engine: 'coop_page',
      url: 'https://www.coop.kyushu-u.ac.jp/',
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
  { universityId: 'fukuoka', shortName: '福大', officialRootUrl: 'https://www.fukuoka-u.ac.jp/', newsFeedUrl: 'https://www.fukuoka-u.ac.jp/' },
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
      .replace(/&nbsp;/g, ' ')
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
    const text = await resp.text();
    return { text: text.slice(0, 350_000), finalUrl };
  } catch {
    return null;
  }
}

/** Parses `https://west2-univ.jp/sp/index.php?t=<shopId>` SSR HTML into cafeteria notice. */
export function parseWest2CafeteriaHtml(
  html: string,
  sourceUrl: string,
  fallbackLabel: string
): { hallName: string; hours: string; items: Array<{ name: string; price: string }> } | null {
  const h1Raw = html.match(/<h1[^>]*id=["']title["'][^>]*>([\s\S]*?)<\/h1>/i)?.[1] ?? '';
  const titleRaw = html.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? '';
  const hallName = decodeHtmlText(h1Raw) || decodeHtmlText(titleRaw) || fallbackLabel;
  const storeInfoRaw = html.match(/<div[^>]*id=["']storeInfo["'][^>]*>([\s\S]*?)<\/div>/i)?.[1] ?? '';
  const hours = decodeHtmlText(storeInfoRaw);

  const items: Array<{ name: string; price: string }> = [];
  const itemMatches = [...html.matchAll(/<li>\s*<a[^>]+href=["']detail\.php\?[^"']+["'][^>]*>([\s\S]*?)<\/a>\s*<\/li>/gi)];
  for (const m of itemMatches) {
    const block = m[1] ?? '';
    const name = decodeHtmlText(block.match(/<h3[^>]*>([\s\S]*?)<\/h3>/i)?.[1] ?? '');
    const price = decodeHtmlText(block.match(/<span[^>]*class=["'][^"']*price[^"']*["'][^>]*>([\s\S]*?)<\/span>/i)?.[1] ?? '');
    if (name && !items.some((it) => it.name === name)) {
      items.push({ name, price });
    }
    if (items.length >= 6) break;
  }

  if (!hours && items.length === 0) return null;
  return { hallName, hours, items };
}

/** Parses `https://comenu.jp/<slug>/<shopId>/menu` SSR HTML into cafeteria menu items. */
export function parseCoMenuHtml(
  html: string,
  fallbackLabel: string
): { hallName: string; items: Array<{ name: string; price: string }> } | null {
  const rawTitle = decodeHtmlText(html.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? '');
  const hallName =
    rawTitle
      .replace(/^メニュー\s*\|\s*/, '')
      .replace(/\s*\|\s*CoMenu\+?$/i, '')
      .trim() || fallbackLabel;

  const cards = [...html.matchAll(/<a[^>]+href=["']\/[^"'\/]+\/\d+\/menu\/\d+["'][^>]*>([\s\S]*?)<\/a>/gi)];
  const items: Array<{ name: string; price: string }> = [];
  for (const card of cards) {
    const block = card[1] ?? '';
    const alt = decodeHtmlText(block.match(/alt=["']([^"']+)["']/i)?.[1] ?? '');
    const cardText = decodeHtmlText(block);
    const priceMatch = cardText.match(/[¥￥]\s*([0-9,]+)/);
    const price = priceMatch ? `¥${priceMatch[1]}` : '';
    const name = alt || cardText.replace(/[¥￥]\s*[0-9,]+.*$/, '').trim();
    if (name && !items.some((it) => it.name === name)) {
      items.push({ name, price });
    }
    if (items.length >= 6) break;
  }
  if (items.length === 0) return null;
  return { hallName, items };
}

async function crawlCafeteriaNotice(
  target: UniversityConvenienceTarget
): Promise<ParsedConvenienceNotice | null> {
  const caf = target.cafeteria;
  if (!caf) return null;

  if (caf.engine === 'west2') {
    let shopUrl = caf.defaultShopId
      ? `https://west2-univ.jp/sp/index.php?t=${encodeURIComponent(caf.defaultShopId)}`
      : null;
    let shopListSummary = '';

    const indexPage = await fetchTextSafe(caf.url, 6000);
    if (indexPage) {
      const shopMatches = [
        ...indexPage.text.matchAll(/href=["']((?:index|menu)\.php\?t=(\d+))["'][^>]*>([\s\S]*?)<\/a>/gi),
      ];
      if (!shopUrl && shopMatches[0]?.[2]) {
        shopUrl = `https://west2-univ.jp/sp/index.php?t=${shopMatches[0][2]}`;
      }
      const hallNames = Array.from(
        new Set(
          shopMatches
            .slice(0, 4)
            .map((m) => decodeHtmlText(m[3] ?? '').split(/\s+/)[0])
            .filter(Boolean)
        )
      );
      if (hallNames.length > 0) {
        shopListSummary = `対象食堂: ${hallNames.join(' / ')}`;
      }
    }

    if (shopUrl) {
      const shopPage = await fetchTextSafe(shopUrl, 6000);
      if (shopPage) {
        const parsed = parseWest2CafeteriaHtml(shopPage.text, shopPage.finalUrl, caf.label);
        if (parsed) {
          const lines: string[] = [];
          if (parsed.hours) lines.push(`営業時間: ${parsed.hours}`);
          if (parsed.items.length > 0) {
            lines.push(
              `本日のおすすめ:\n${parsed.items
                .map((it) => `・${it.name}${it.price ? `（${it.price}）` : ''}`)
                .join('\n')}`
            );
          }
          if (shopListSummary) lines.push(shopListSummary);
          return {
            prefixKey: '【学食】',
            title: `【学食】${parsed.hallName}`,
            body: lines.join('\n\n'),
            sourceUrl: shopPage.finalUrl,
            isImportant: false,
            expiresAtIso: getJstEndOfDayIso(0),
            campusCode: 'cafeteria',
          };
        }
      }
    }
  }

  if (caf.engine === 'comenu' && caf.comenuSlug) {
    let shopId = caf.defaultShopId ?? '';
    let hallNames: string[] = [];
    const listPage = await fetchTextSafe(caf.url, 6000);
    if (listPage) {
      const links = [
        ...listPage.text.matchAll(
          new RegExp(`href=["']/${caf.comenuSlug}/(\\d+)["'][^>]*>([\\s\\S]*?)<\\/a>`, 'gi')
        ),
      ];
      if (!shopId && links[0]?.[1]) shopId = links[0][1];
      hallNames = Array.from(
        new Set(
          links
            .map((m) => decodeHtmlText(m[2] ?? '').replace(/\s*営業時間.*$/, '').trim())
            .filter((s) => s.length >= 3 && s.length <= 40)
        )
      ).slice(0, 4);
    }

    if (shopId) {
      const menuUrl = `https://comenu.jp/${caf.comenuSlug}/${shopId}/menu`;
      const menuPage = await fetchTextSafe(menuUrl, 6500);
      if (menuPage) {
        const parsed = parseCoMenuHtml(menuPage.text, caf.label);
        if (parsed) {
          const lines: string[] = [
            `本日の提供メニュー（一部）:\n${parsed.items
              .map((it) => `・${it.name}${it.price ? `（${it.price}）` : ''}`)
              .join('\n')}`,
          ];
          if (hallNames.length > 0) {
            lines.push(`生協食堂一覧: ${hallNames.join(' / ')}`);
          }
          return {
            prefixKey: '【学食】',
            title: `【学食】${parsed.hallName}`,
            body: lines.join('\n\n'),
            sourceUrl: menuUrl,
            isImportant: false,
            expiresAtIso: getJstEndOfDayIso(0),
            campusCode: 'cafeteria',
          };
        }
      }
    }
  }

  if (caf.engine === 'coop_page') {
    const coopPage = await fetchTextSafe(caf.url, 6000);
    if (coopPage) {
      const cleanHtml = coopPage.text
        .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style\b[\s\S]*?<\/style>/gi, ' ');
      const anchors = [...cleanHtml.matchAll(/<a\b[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)];
      const highlights: string[] = [];
      for (const a of anchors) {
        const txt = decodeHtmlText(a[2] ?? '');
        if (
          txt.length >= 6 &&
          txt.length <= 90 &&
          /(食堂|メニュー|営業|弁当|カフェ|フェア|ミール|ランチ)/.test(txt) &&
          !highlights.includes(txt)
        ) {
          highlights.push(txt);
        }
        if (highlights.length >= 4) break;
      }
      return {
        prefixKey: '【学食】',
        title: `【学食】${caf.label}`,
        body:
          highlights.length > 0
            ? `生協食堂の最新案内:\n${highlights.map((h) => `・${h}`).join('\n')}`
            : `${target.shortName}大学生協の食堂営業時間・日替わりメニューは公式サイトで確認できます。`,
        sourceUrl: coopPage.finalUrl,
        isImportant: false,
        expiresAtIso: getJstEndOfDayIso(0),
        campusCode: 'cafeteria',
      };
    }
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
      ): Promise<{ pushKind: NoticePushKind; prefKey: string; pushTitle: string; sourceRef: string }> => {
        const cleanTitle = sanitizeDbText(item.title).slice(0, 120);
        const cleanBody = sanitizeDbText(item.body).slice(0, 300);
        const contentHash = (await sha256Hex(`${cleanTitle}\n${cleanBody}`)).slice(0, 16);
        if (item.prefixKey === '【学食】') {
          return {
            pushKind: 'cafeteria_notice',
            prefKey: 'cafeteria',
            pushTitle: '🍽️ 本日の学食・食堂情報',
            sourceRef: `conv_caf_${todayJst}_${target.universityId}`,
          };
        }
        if (item.prefixKey === '【学年暦】') {
          return {
            pushKind: 'calendar_notice',
            prefKey: 'academicCalendar',
            pushTitle: '📅 学年暦・学事予定',
            sourceRef: `conv_cal_${target.universityId}_${contentHash}`,
          };
        }
        if (item.prefixKey === '【シャトルバス】') {
          return {
            pushKind: 'shuttle_notice',
            prefKey: 'shuttle',
            pushTitle: item.isImportant ? '🚌 シャトルバス臨時・運休情報' : '🚌 シャトルバス運行案内',
            sourceRef: `conv_shu_${todayJst}_${target.universityId}_${item.isImportant ? contentHash : 'daily'}`,
          };
        }
        return {
          pushKind: 'campus_life_notice',
          prefKey: 'campusLife',
          pushTitle: item.prefixKey === '【図書館】' ? '📚 図書館 開館・利用案内' : '🏫 学生生活・学内案内',
          sourceRef: `conv_life_${target.universityId}_${contentHash}`,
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
        const { error } = await admin.from('university_notices').insert({
          university_id: target.universityId,
          category: 'university',
          is_important: item.isImportant,
          title: cleanTitle,
          body: cleanBody,
          source_url: sanitizeDbText(item.sourceUrl),
          campus_code: item.campusCode,
          expires_at: item.expiresAtIso,
        });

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
            const pushBody = (cleanBody.replace(/\s+/g, ' ').trim() || cleanTitle).slice(0, 120);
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
              .map((u) => ({
                user_id: u.id,
                kind: 'system',
                title: meta.pushTitle,
                body: pushBody,
                target_tab: 0,
                source_ref: meta.sourceRef,
              }));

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
