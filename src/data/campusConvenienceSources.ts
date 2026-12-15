import { getUniversityMeta, UNIVERSITIES } from '@/data/universities';

export type CafeteriaEngine = 'west2' | 'comenu' | 'coop_page' | 'official_portal';

export interface CampusConvenienceSource {
  universityId: string;
  officialRootUrl: string;
  newsFeedUrl: string;
  calendarUrl: string;
  cafeteriaEngine: CafeteriaEngine;
  cafeteriaUrl: string;
  cafeteriaLabel: string;
  comenuSlug?: string;
  defaultShopId?: string;
  shuttleUrl: string;
  hasDedicatedShuttle: boolean;
  shuttleLabel: string;
  shuttleSummary: string;
  libraryUrl?: string;
}

const VERIFIED_NEWS_FEEDS: Record<string, string> = {
  ritsumei: 'https://www.ritsumei.ac.jp/news/',
  doshisha: 'https://www.doshisha.ac.jp/news/',
  kyoto: 'https://www.kyoto-u.ac.jp/ja/rss.xml',
  osaka: 'https://www.osaka-u.ac.jp/++api++/ja/news/@search?sort_on=effective&sort_order=descending&b_size=15',
  kobe: 'https://www.kobe-u.ac.jp/ja/',
  kansai: 'https://www.kansai-u.ac.jp/ja/',
  kwangaku: 'https://www.kwansei.ac.jp/news/',
  kindai: 'https://www.kindai.ac.jp/',
  ryukoku: 'https://www.ryukoku.ac.jp/nc/news/',
  kyotosangyo: 'https://www.kyoto-su.ac.jp/news/',
  konan: 'https://www.konan-u.ac.jp/news/top',
  utokyo: 'https://www.u-tokyo.ac.jp/focus/ja/index.html',
  isct: 'https://www.isct.ac.jp/ja',
  hitotsubashi: 'https://www.hit-u.ac.jp/news/',
  waseda: 'https://www.waseda.jp/top/feed',
  keio: 'https://www.students.keio.ac.jp/com/class/schedule/academic-calendar.html',
  meiji: 'https://www.meiji.ac.jp/',
  aogaku: 'https://www.aoyama.ac.jp/news/',
  rikkyo: 'https://www.rikkyo.ac.jp/news/',
  chuo: 'https://www.chuo-u.ac.jp/news/',
  hosei: 'https://www.hosei.ac.jp/info/',
  sophia: 'https://www.sophia.ac.jp/jpn/',
  icu: 'https://www.icu.ac.jp/news/',
  tus: 'https://www.tus.ac.jp/today/',
  gakushuin: 'https://www.univ.gakushuin.ac.jp/news/',
  kokugakuin: 'https://www.kokugakuin.ac.jp/',
  seikei: 'https://www.seikei.ac.jp/university/news_topics/',
  shibaura: 'https://www.shibaura-it.ac.jp/',
  chiba: 'https://www.chiba-u.jp/news/',
  ynu: 'https://www.ynu.ac.jp/ynu-top/json/headlines/other/ynu.json',
  tufs: 'https://www.tufs.ac.jp/NEWS/',
  ocha: 'https://www.ocha.ac.jp/pnews.html',
  tmu: 'https://www.tmu.ac.jp/news/',
  tsukuba: 'https://www.tsukuba.ac.jp/news/',
  nihon: 'https://www.nihon-u.ac.jp/',
  toyo: 'https://www.toyo.ac.jp/news/feed.xml',
  komazawa: 'https://www.komazawa-u.ac.jp/news/',
  senshu: 'https://www.senshu-u.ac.jp/json/nabi00000285.json',
  meijigakuin: 'https://www.meijigakuin.ac.jp/news/',
  teikyo: 'https://www.teikyo-u.ac.jp/',
  chibatech: 'https://chibatech.ac.jp/news/',
  hokudai: 'https://www.hokudai.ac.jp/news/',
  tohoku: 'https://www.tohoku.ac.jp/japanese/',
  tohokugakuin: 'https://www.tohoku-gakuin.ac.jp/info/',
  nagoya: 'https://www.nagoya-u.ac.jp/',
  kanazawa: 'https://www.kanazawa-u.ac.jp/news',
  niigata: 'https://www.niigata-u.ac.jp/news/',
  shinshu: 'https://www.shinshu-u.ac.jp/topics/',
  meijo: 'https://www.meijo-u.ac.jp/news/',
  chukyo: 'https://www.chukyo-u.ac.jp/news/',
  hiroshima: 'https://www.hiroshima-u.ac.jp/news',
  okayama: 'https://www.okayama-u.ac.jp/',
  kyushu: 'https://www.kyushu-u.ac.jp/ja/notices/',
  kumamoto: 'https://www.kumamoto-u.ac.jp/whatsnew/news_gakusei',
  kagoshima: 'https://www.kagoshima-u.ac.jp/topics/',
  fukuoka: 'https://www.fukuoka-u.ac.jp/',
};

type PartialOverride = Partial<Omit<CampusConvenienceSource, 'universityId'>>;

const VERIFIED_CONVENIENCE_OVERRIDES: Record<string, PartialOverride> = {
  ritsumei: {
    officialRootUrl: 'https://www.ritsumei.ac.jp/',
    calendarUrl: 'https://www.ritsumei.ac.jp/profile/info/calendar/',
    cafeteriaEngine: 'west2',
    cafeteriaUrl: 'https://west2-univ.jp/sp/ritsmei.php',
    cafeteriaLabel: '立命館生協食堂（衣笠・BKC・OIC）',
    defaultShopId: '650311',
    shuttleUrl: 'https://www.ritsumei.ac.jp/accessmap/',
    hasDedicatedShuttle: true,
    shuttleLabel: 'キャンパス間シャトル・アクセスバス',
    shuttleSummary: '衣笠・BKC・OIC間の連絡バス／南草津・茨木直通バス運行',
  },
  kyoto: {
    officialRootUrl: 'https://www.kyoto-u.ac.jp/ja',
    cafeteriaEngine: 'west2',
    cafeteriaUrl: 'https://west2-univ.jp/sp/kyoto-univ.php',
    cafeteriaLabel: '京大生協食堂（中央・北部・吉田・桂）',
    defaultShopId: '650111',
    shuttleUrl: 'https://www.kyoto-u.ac.jp/ja/access',
    hasDedicatedShuttle: true,
    shuttleLabel: '吉田・桂・宇治キャンパス連絡バス',
    shuttleSummary: '吉田 ⇄ 桂キャンパス連絡バスおよびキャンパス周辺路線バス',
  },
  osaka: {
    officialRootUrl: 'https://www.osaka-u.ac.jp/ja',
    cafeteriaEngine: 'west2',
    cafeteriaUrl: 'https://west2-univ.jp/sp/osaka-univ.php',
    cafeteriaLabel: '大阪大学生協食堂（豊中・吹田・箕面）',
    defaultShopId: '663252',
    shuttleUrl: 'https://www.osaka-u.ac.jp/ja/access/top',
    hasDedicatedShuttle: true,
    shuttleLabel: '学内連絡バス（豊中・吹田・箕面）',
    shuttleSummary: '豊中 ⇄ 吹田 ⇄ 箕面キャンパス間の学内連絡バス運行情報',
  },
  kobe: {
    officialRootUrl: 'https://www.kobe-u.ac.jp/ja/',
    cafeteriaEngine: 'west2',
    cafeteriaUrl: 'https://west2-univ.jp/sp/kobe-univ.php',
    cafeteriaLabel: '神戸大学生協食堂（鶴甲・六甲台）',
    defaultShopId: '677151',
    shuttleLabel: '六甲台周辺バス・アクセス',
    shuttleSummary: '阪急六甲・JR六甲道発 神戸市バス（36系統等）アクセス案内',
  },
  doshisha: {
    officialRootUrl: 'https://www.doshisha.ac.jp/',
    calendarUrl: 'https://www.doshisha.ac.jp/student/index.html',
    cafeteriaEngine: 'west2',
    cafeteriaUrl: 'https://west2-univ.jp/sp/doshisha-univ.php',
    cafeteriaLabel: '同志社生協食堂（今出川・京田辺）',
    defaultShopId: '650220',
    shuttleUrl: 'https://www.doshisha.ac.jp/information/campus/access/bus.html',
    hasDedicatedShuttle: true,
    shuttleLabel: '京田辺キャンパス バス運行案内',
    shuttleSummary: '興戸駅・新田辺駅発着 奈良交通バスおよび京田辺連絡便',
  },
  ryukoku: {
    officialRootUrl: 'https://www.ryukoku.ac.jp/',
    cafeteriaEngine: 'west2',
    cafeteriaUrl: 'https://west2-univ.jp/sp/ryukoku.php',
    cafeteriaLabel: '龍谷大学生協食堂（深草・瀬田）',
    defaultShopId: '650521',
    shuttleLabel: '深草・瀬田キャンパス バス案内',
    shuttleSummary: 'JR瀬田駅発着 帝産湖南交通バス・キャンパス間アクセス',
  },
  konan: {
    officialRootUrl: 'https://www.konan-u.ac.jp/',
    cafeteriaEngine: 'west2',
    cafeteriaUrl: 'https://west2-univ.jp/sp/konan-univ.php',
    cafeteriaLabel: '甲南生協食堂（Hirao Dining Hall 他）',
    defaultShopId: '677551',
  },
  kansai: {
    officialRootUrl: 'https://www.kansai-u.ac.jp/ja/',
    cafeteriaEngine: 'coop_page',
    cafeteriaUrl: 'https://www.kandai.ne.jp/food/index.html',
    cafeteriaLabel: '関大生協 食堂・カフェ案内',
  },
  kwangaku: {
    officialRootUrl: 'https://www.kwansei.ac.jp/',
    cafeteriaEngine: 'coop_page',
    cafeteriaUrl: 'https://www.kgcoop.jp/food/',
    cafeteriaLabel: '関学生協 食堂・フード案内',
    shuttleUrl: 'https://www.kwansei.ac.jp/access/',
    hasDedicatedShuttle: true,
    shuttleLabel: '西宮上ケ原 ⇄ 神戸三田シャトルバス',
    shuttleSummary: '上ケ原・神戸三田キャンパス間シャトルおよび神姫バス案内',
  },
  utokyo: {
    officialRootUrl: 'https://www.u-tokyo.ac.jp/ja/index.html',
    cafeteriaEngine: 'comenu',
    cafeteriaUrl: 'https://comenu.jp/tokyo-univ',
    comenuSlug: 'tokyo-univ',
    defaultShopId: '390144',
    cafeteriaLabel: '東大生協食堂（中央・駒場・銀杏 他）',
    libraryUrl: 'https://www.lib.u-tokyo.ac.jp/ja',
    shuttleUrl: 'https://www.u-tokyo.ac.jp/ja/about/campus-guide/index.html',
  },
  waseda: {
    officialRootUrl: 'https://www.waseda.jp/top/',
    cafeteriaEngine: 'comenu',
    cafeteriaUrl: 'https://comenu.jp/waseda-univ',
    comenuSlug: 'waseda-univ',
    defaultShopId: '390243',
    cafeteriaLabel: '早稲田生協食堂（大隈・戸山・理工・所沢）',
    hasDedicatedShuttle: true,
    shuttleLabel: '早稲田 ⇄ 西早稲田 連絡バス・所沢スクールバス',
    shuttleSummary: '早稲田〜西早稲田連絡バス／小手指駅〜所沢キャンパス スクールバス',
  },
  chiba: {
    officialRootUrl: 'https://www.chiba-u.ac.jp/',
    cafeteriaEngine: 'comenu',
    cafeteriaUrl: 'https://comenu.jp/chiba-univ',
    comenuSlug: 'chiba-univ',
    defaultShopId: '391606',
    cafeteriaLabel: '千葉大学生協食堂',
  },
  hokudai: {
    officialRootUrl: 'https://www.hokudai.ac.jp/',
    cafeteriaEngine: 'comenu',
    cafeteriaUrl: 'https://comenu.jp/hokkaido-univ',
    comenuSlug: 'hokkaido-univ',
    defaultShopId: '110130',
    cafeteriaLabel: '北大生協食堂（中央・北部・クラーク 他）',
  },
  niigata: {
    officialRootUrl: 'https://www.niigata-u.ac.jp/',
    cafeteriaEngine: 'comenu',
    cafeteriaUrl: 'https://comenu.jp/niigata-univ',
    comenuSlug: 'niigata-univ',
    defaultShopId: '397604',
    cafeteriaLabel: '新潟大学生協食堂（五十嵐・旭町）',
  },
  kanazawa: {
    officialRootUrl: 'https://www.kanazawa-u.ac.jp/',
    cafeteriaEngine: 'west2',
    cafeteriaUrl: 'https://west2-univ.jp/sp/kanazawa-univ.php',
    cafeteriaLabel: '金沢大学生協食堂（角間・宝町）',
    defaultShopId: '617211',
    hasDedicatedShuttle: true,
    shuttleLabel: '角間キャンパス 路線バス・アクセス',
    shuttleSummary: '金沢駅兼六園口発 金沢大学（角間）行き北鉄バス運行案内',
  },
  kumamoto: {
    officialRootUrl: 'https://www.kumamoto-u.ac.jp/',
    cafeteriaEngine: 'west2',
    cafeteriaUrl: 'https://west2-univ.jp/sp/kumamoto-univ.php',
    cafeteriaLabel: '熊本大学生協食堂（黒髪・本荘）',
    defaultShopId: '918831',
  },
  kagoshima: {
    officialRootUrl: 'https://www.kagoshima-u.ac.jp/',
    cafeteriaEngine: 'west2',
    cafeteriaUrl: 'https://west2-univ.jp/sp/kagoshima-univ.php',
    cafeteriaLabel: '鹿児島大学生協食堂（中央・教育・桜ヶ丘）',
    defaultShopId: '917731',
  },
  nagoya: {
    officialRootUrl: 'https://www.nagoya-u.ac.jp/',
    cafeteriaEngine: 'coop_page',
    cafeteriaUrl: 'https://www.nucoop.jp/food/',
    cafeteriaLabel: '名大生協 食堂・弁当情報',
  },
  tohoku: {
    officialRootUrl: 'https://www.tohoku.ac.jp/japanese/',
    cafeteriaEngine: 'coop_page',
    cafeteriaUrl: 'https://www.tohoku.u-coop.or.jp/',
    cafeteriaLabel: '東北大学生協 食堂・店舗情報',
    hasDedicatedShuttle: true,
    shuttleLabel: '青葉山・川内 キャンパスバス',
    shuttleSummary: '川内 ⇄ 青葉山キャンパス連絡・地下鉄東西線アクセス',
  },
  hiroshima: {
    officialRootUrl: 'https://www.hiroshima-u.ac.jp/',
    cafeteriaEngine: 'coop_page',
    cafeteriaUrl: 'https://www.hucoop.jp/',
    cafeteriaLabel: '広大生協 食堂・ショップ案内',
    shuttleUrl: 'https://www.hiroshima-u.ac.jp/access',
    hasDedicatedShuttle: true,
    shuttleLabel: '西条駅 ⇄ 東広島キャンパス 路線バス',
    shuttleSummary: 'JR西条駅・東広島駅〜広島大学（東広島キャンパス）路線バス案内',
  },
  kyushu: {
    officialRootUrl: 'https://www.kyushu-u.ac.jp/ja/',
    calendarUrl: 'https://www.kyushu-u.ac.jp/ja/faculty/schedule/',
    cafeteriaEngine: 'coop_page',
    cafeteriaUrl: 'https://www.coop.kyushu-u.ac.jp/',
    cafeteriaLabel: '九大生協 食堂メニュー・営業情報',
    libraryUrl: 'https://www.kyushu-u.ac.jp/ja/university/organization/toshokan',
    shuttleUrl: 'https://www.kyushu-u.ac.jp/ja/campus/',
    hasDedicatedShuttle: true,
    shuttleLabel: '伊都キャンパス 昭和バス・学内連絡バス',
    shuttleSummary: '九大学研都市駅 ⇄ 伊都キャンパス 昭和バス／ウエスト・センター間連絡',
  },
  meiji: {
    officialRootUrl: 'https://www.meiji.ac.jp/',
    calendarUrl: 'https://www.meiji.ac.jp/koho/academic_calendar/',
    libraryUrl: 'https://www.meiji.ac.jp/koho/institution/library/',
    shuttleUrl: 'https://www.meiji.ac.jp/koho/campus_guide/suruga/access.html',
  },
  chuo: {
    officialRootUrl: 'https://www.chuo-u.ac.jp/',
    calendarUrl: 'https://www.chuo-u.ac.jp/aboutus/overview/college_calendar/',
    shuttleUrl: 'https://www.chuo-u.ac.jp/access/tama/',
    hasDedicatedShuttle: true,
    shuttleLabel: '多摩キャンパス モノレール・バス案内',
    shuttleSummary: '中央大学・明星大学駅／立川・豊田・高幡不動方面バス案内',
  },
  hosei: {
    officialRootUrl: 'https://www.hosei.ac.jp/',
    shuttleUrl: 'https://www.hosei.ac.jp/tama/access/',
    hasDedicatedShuttle: true,
    shuttleLabel: '多摩キャンパス急行バス・青バス',
    shuttleSummary: '西八王子・めじろ台・相原駅発 多摩キャンパス急行バス／構内循環バス',
  },
  tsukuba: {
    officialRootUrl: 'https://www.tsukuba.ac.jp/',
    calendarUrl: 'https://www.tsukuba.ac.jp/campuslife/calendar-school/',
    libraryUrl: 'https://www.tsukuba.ac.jp/about/organization-library/',
    shuttleUrl: 'https://www.tsukuba.ac.jp/access/',
    hasDedicatedShuttle: true,
    shuttleLabel: '筑波大学循環バス（右回り・左回り）',
    shuttleSummary: 'つくばセンター ⇄ 第一〜第三エリア・春日・医学エリア循環バス',
  },
  sophia: {
    officialRootUrl: 'https://www.sophia.ac.jp/jpn/',
    shuttleUrl: 'https://www.sophia.ac.jp/jpn/aboutsophia/access/',
  },
  keio: {
    officialRootUrl: 'https://www.keio.ac.jp/',
    calendarUrl: 'https://www.students.keio.ac.jp/com/class/schedule/academic-calendar.html',
    cafeteriaEngine: 'coop_page',
    cafeteriaUrl: 'https://www.univcoop.jp/keio/',
    cafeteriaLabel: '慶應生協 食堂・営業情報',
    hasDedicatedShuttle: true,
    shuttleLabel: 'SFC 連節バス（ツインライナー）案内',
    shuttleSummary: '湘南台駅・辻堂駅発 慶應義塾大学SFC行き直行・連節バス',
  },
};

function deriveRootUrlFromFeed(feedUrl: string, fallbackUrl: string): string {
  for (const candidate of [feedUrl, fallbackUrl]) {
    try {
      const parsed = new URL(candidate);
      return `${parsed.protocol}//${parsed.hostname}/`;
    } catch {
      // continue
    }
  }
  return 'https://www.ritsumei.ac.jp/';
}

export const CAMPUS_CONVENIENCE_SOURCES: Record<string, CampusConvenienceSource> = Object.fromEntries(
  UNIVERSITIES.map((uni) => {
    const newsFeedUrl = VERIFIED_NEWS_FEEDS[uni.id] ?? uni.syllabusUrl;
    const ov = VERIFIED_CONVENIENCE_OVERRIDES[uni.id] ?? {};
    const officialRootUrl = ov.officialRootUrl ?? deriveRootUrlFromFeed(newsFeedUrl, uni.syllabusUrl);
    const firstCampus = uni.campuses[0];
    const defaultShuttleLabel = firstCampus
      ? `${firstCampus.name}キャンパス バス・アクセス`
      : `${uni.shortName} アクセス案内`;
    const defaultShuttleSummary = firstCampus
      ? `${firstCampus.station}・周辺路線からの通学・キャンパスアクセス案内`
      : `${uni.shortName} 公式アクセス・連絡バス情報`;

    return [
      uni.id,
      {
        universityId: uni.id,
        officialRootUrl,
        newsFeedUrl,
        calendarUrl: ov.calendarUrl ?? officialRootUrl,
        cafeteriaEngine: ov.cafeteriaEngine ?? 'official_portal',
        cafeteriaUrl: ov.cafeteriaUrl ?? 'https://gakushoku.coop/',
        cafeteriaLabel: ov.cafeteriaLabel ?? `${uni.shortName} 生協・学食案内`,
        ...(ov.comenuSlug ? { comenuSlug: ov.comenuSlug } : {}),
        ...(ov.defaultShopId ? { defaultShopId: ov.defaultShopId } : {}),
        shuttleUrl: ov.shuttleUrl ?? officialRootUrl,
        hasDedicatedShuttle: Boolean(ov.hasDedicatedShuttle),
        shuttleLabel: ov.shuttleLabel ?? defaultShuttleLabel,
        shuttleSummary: ov.shuttleSummary ?? defaultShuttleSummary,
        ...(ov.libraryUrl ? { libraryUrl: ov.libraryUrl } : {}),
      } satisfies CampusConvenienceSource,
    ];
  })
);

export function resolveCampusConvenienceSourceFromMeta(meta: {
  id: string;
  shortName: string;
  syllabusUrl: string;
  campuses?: Array<{ name: string; station: string }>;
}): CampusConvenienceSource {
  if (CAMPUS_CONVENIENCE_SOURCES[meta.id]) {
    return CAMPUS_CONVENIENCE_SOURCES[meta.id];
  }
  const firstCampus = meta.campuses?.[0];
  return {
    universityId: meta.id,
    officialRootUrl: deriveRootUrlFromFeed('', meta.syllabusUrl),
    newsFeedUrl: meta.syllabusUrl,
    calendarUrl: meta.syllabusUrl,
    cafeteriaEngine: 'official_portal',
    cafeteriaUrl: 'https://gakushoku.coop/',
    cafeteriaLabel: `${meta.shortName} 生協・学食案内`,
    shuttleUrl: meta.syllabusUrl,
    hasDedicatedShuttle: false,
    shuttleLabel: firstCampus ? `${firstCampus.name}キャンパス バス・アクセス` : `${meta.shortName} アクセス案内`,
    shuttleSummary: firstCampus
      ? `${firstCampus.station}・周辺路線からの通学・キャンパスアクセス案内`
      : `${meta.shortName} 公式アクセス・連絡バス情報`,
  };
}

export function getCampusConvenienceSource(uniOrId: string): CampusConvenienceSource {
  const meta = getUniversityMeta(uniOrId);
  return resolveCampusConvenienceSourceFromMeta(meta);
}
