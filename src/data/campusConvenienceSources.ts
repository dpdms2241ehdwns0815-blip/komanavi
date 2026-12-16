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
    shuttleUrl: 'https://www.kobe-u.ac.jp/ja/site/access/',
    shuttleLabel: '神戸大学 市バス案内（36・16・110系統）',
    shuttleSummary: 'JR六甲道・阪急六甲・阪神御影 ⇔ 神大正門・本部・鶴甲',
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
    shuttleUrl: 'https://www.ryukoku.ac.jp/about/campus_traffic/traffic/t_seta.html',
    hasDedicatedShuttle: true,
    shuttleLabel: '龍谷大学 瀬田直行バス・学内シャトル',
    shuttleSummary: 'JR瀬田駅（帝産バス）・中書島直行便／深草⇔瀬田⇔大宮シャトル',
  },
  konan: {
    officialRootUrl: 'https://www.konan-u.ac.jp/',
    cafeteriaEngine: 'west2',
    cafeteriaUrl: 'https://west2-univ.jp/sp/konan-univ.php',
    cafeteriaLabel: '甲南生協食堂（Hirao Dining Hall 他）',
    defaultShopId: '677551',
    shuttleUrl: 'https://www.konan-u.ac.jp/access/',
    shuttleLabel: '甲南大学 バス・アクセス（神姫・神戸市バス）',
    shuttleSummary: 'ポートアイランド（神姫バス ポーアイキャンパス）／岡本・西宮',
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
    shuttleLabel: '東大 バス・アクセス（都営上01/茶07・柏シャトル）',
    shuttleSummary: '本郷（都営 上01/茶07 東大構内）・駒場（渋51）・柏（シャトル/東武バス）',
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
    shuttleUrl: 'https://www.keiseibus.co.jp/',
    shuttleLabel: '千葉大学 バス・アクセス（亥鼻 京成バス千03）',
    shuttleSummary: 'JR千葉駅東口7番 ⇔ 千葉大医学部・大学病院／西千葉徒歩2分',
  },
  hokudai: {
    officialRootUrl: 'https://www.hokudai.ac.jp/',
    cafeteriaEngine: 'comenu',
    cafeteriaUrl: 'https://comenu.jp/hokkaido-univ',
    comenuSlug: 'hokkaido-univ',
    defaultShopId: '110130',
    cafeteriaLabel: '北大生協食堂（中央・北部・クラーク 他）',
    shuttleUrl: 'https://www.hokudai.ac.jp/introduction/campus/campusmap/',
    shuttleLabel: '北海道大学 バス・アクセス（函館バス111・高速はこだて号）',
    shuttleSummary: '札幌（札幌駅北口徒歩7分・高速はこだて号）／函館（函館バス 北大前）',
  },
  niigata: {
    officialRootUrl: 'https://www.niigata-u.ac.jp/',
    cafeteriaEngine: 'comenu',
    cafeteriaUrl: 'https://comenu.jp/niigata-univ',
    comenuSlug: 'niigata-univ',
    defaultShopId: '397604',
    cafeteriaLabel: '新潟大学生協食堂（五十嵐・旭町）',
    shuttleUrl: 'https://www.niigata-u.ac.jp/university/access/',
    shuttleLabel: '新潟大学 路線バス（新潟交通 W2 西小針線）',
    shuttleSummary: '新潟駅7番のりば ⇔ 市役所前（旭町）・新大正門/中門/西門',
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
    shuttleUrl: 'https://www.kumamoto-u.ac.jp/campusjouhou/access',
    shuttleLabel: '熊本大学 路線バス（産交 E2/E3・熊本都市バス）',
    shuttleSummary: '熊本駅・桜町BT ⇔ 熊本大学前（黒髪）・大学病院前（本荘）',
  },
  kagoshima: {
    officialRootUrl: 'https://www.kagoshima-u.ac.jp/',
    cafeteriaEngine: 'west2',
    cafeteriaUrl: 'https://west2-univ.jp/sp/kagoshima-univ.php',
    cafeteriaLabel: '鹿児島大学生協食堂（中央・教育・桜ヶ丘）',
    defaultShopId: '917731',
    shuttleUrl: 'https://www.kagoshima-u.ac.jp/about/access.html',
    shuttleLabel: '鹿児島大学 バス案内（市営18番・鹿児島交通14/19番）',
    shuttleSummary: '鹿児島中央駅・郡元 ⇔ 大学病院前（桜ヶ丘）／市電アクセス',
  },
  nagoya: {
    officialRootUrl: 'https://www.nagoya-u.ac.jp/',
    cafeteriaEngine: 'coop_page',
    cafeteriaUrl: 'https://www.nucoop.jp/food/',
    cafeteriaLabel: '名大生協 食堂・弁当情報',
    shuttleUrl: 'https://www.nagoya-u.ac.jp/contact/directions.html',
    shuttleLabel: '名古屋大学 路線バス（市バス 昭和巡回）',
    shuttleSummary: '金山・鶴舞公園・名大病院 ⇔ 名古屋大学（東山）',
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
    shuttleLabel: '上智大学 バス・アクセス（白61 聖母病院入口）',
    shuttleSummary: '目白聖母（都営 白61・池65）／四谷（四ツ谷駅徒歩5分）',
  },
  isct: {
    shuttleUrl: 'https://www.isct.ac.jp/ja/001/about/campuses-and-offices',
    shuttleLabel: '東京科学大学 バス・アクセス',
    shuttleSummary: '湯島（都営 東43・茶51）・大岡山・すずかけ台・田町案内',
  },
  hitotsubashi: {
    shuttleUrl: 'https://www.hit-u.ac.jp/guide/campus/kunitachi.html',
    shuttleLabel: '一橋大学 バス・アクセス（京王・立川・西武バス）',
    shuttleSummary: '国立（京王 国17/18・立川バス）・小平国際（西武 寺61）',
  },
  okayama: {
    shuttleUrl: 'https://www.okayama-u.ac.jp/tp/access/index.html',
    shuttleLabel: '岡山大学 岡電バス案内（47・2H系統）',
    shuttleSummary: '岡山駅西口22番（津島 47系統）／東口（鹿田 大学病院行）',
  },
  shinshu: {
    shuttleUrl: 'https://www.shinshu-u.ac.jp/access/',
    shuttleLabel: '信州大学 路線バス案内（松本・長野・上田・伊那）',
    shuttleSummary: '松本駅23番 アルピコ交通（信大横田循環線・浅間線）ほか',
  },
  ynu: {
    shuttleUrl: 'https://www.ynu.ac.jp/access/',
    shuttleLabel: '横浜国立大学 構内乗入バス（浜10・201・329系統）',
    shuttleSummary: '横浜駅西口10番（相鉄）・14番（市営）⇔ 横浜国立大学正門前',
  },
  tufs: {
    shuttleUrl: 'https://www.tufs.ac.jp/abouttufs/contactus/access.html',
    shuttleLabel: '東京外大 路線バス（京王バス 調33）',
    shuttleSummary: '調布駅北口 ⇔ 東京外国語大学前 ⇔ 多磨駅',
  },
  ocha: {
    shuttleUrl: 'https://www.ocha.ac.jp/access/index.html',
    shuttleLabel: 'お茶の水女子大 バス・アクセス（都営 都02/都02乙）',
    shuttleSummary: '大塚駅前・茗荷谷駅前 ⇔ 大塚二丁目（正門前徒歩1分）',
  },
  tmu: {
    shuttleUrl: 'https://www.tmu.ac.jp/campus_guide/access.html',
    hasDedicatedShuttle: true,
    shuttleLabel: '東京都立大 連絡バス・路線バス（豊56）',
    shuttleSummary: '南大沢 ⇔ 日野キャンパス間連絡バス／豊田駅発 京王 豊56',
  },
  aogaku: {
    shuttleUrl: 'https://www.aoyama.ac.jp/outline/campus/access.html',
    shuttleLabel: '青山学院大 バス・アクセス（渋88・相02）',
    shuttleSummary: '渋谷・表参道徒歩圏／都営 渋88・淵野辺駅周辺 神奈中バス',
  },
  rikkyo: {
    shuttleUrl: 'https://www.rikkyo.ac.jp/access/niiza/',
    hasDedicatedShuttle: true,
    shuttleLabel: '立教大 新座スクールバス・西武バス',
    shuttleSummary: '志木駅・新座駅 ⇔ 新座キャンパス 無料スクールバス・西武バス',
  },
  icu: {
    shuttleUrl: 'https://www.icu.ac.jp/about/access/',
    shuttleLabel: 'ICU 構内直通バス（小田急バス 境93・鷹51）',
    shuttleSummary: '武蔵境駅南口2番（境93）・三鷹駅南口5番（鷹51）⇔ ICU構内',
  },
  nihon: {
    shuttleUrl: 'https://www.nihon-u.ac.jp/',
    shuttleLabel: '日本大学 バス・アクセス（津田沼・三軒茶屋）',
    shuttleSummary: '津田沼駅北口4・5番 京成バス（生産工・実籾）／東急バス 日大前',
  },
  komazawa: {
    shuttleUrl: 'https://www.komazawa-u.ac.jp/access/',
    shuttleLabel: '駒澤大学 バス・アクセス（東急バス 渋11）',
    shuttleSummary: '駒沢大学駅徒歩10分／東急バス 渋11（渋谷〜駒沢大学駅前）',
  },
  senshu: {
    shuttleUrl: 'https://www.senshu-u.ac.jp/access.html',
    hasDedicatedShuttle: true,
    shuttleLabel: '専修大 生田バス（小田急・川崎市・直行便）',
    shuttleSummary: '向ヶ丘遊園駅・生田駅・あざみ野駅直行便 ⇔ 専修大学前',
  },
  kindai: {
    shuttleUrl: 'https://www.kindai.ac.jp/access/',
    hasDedicatedShuttle: true,
    shuttleLabel: '近畿大学 100円直行バス・奈良/南海バス',
    shuttleSummary: '八戸ノ里駅⇔東大阪 ¥100直行便・富雄駅⇔奈良・泉ヶ丘駅⇔狭山',
  },
  kyotosangyo: {
    shuttleUrl: 'https://www.kyoto-su.ac.jp/access/',
    hasDedicatedShuttle: true,
    shuttleLabel: '京都産業大 上賀茂シャトル・京都バス40系統',
    shuttleSummary: '国際会館駅（京都バス40）・北大路BT（市バス北3）・上賀茂シャトル',
  },
  meijigakuin: {
    shuttleUrl: 'https://www.meijigakuin.ac.jp/access/',
    shuttleLabel: '明治学院大 江ノ電バス（戸塚）・都営（品93）',
    shuttleSummary: '戸塚駅東口⇔横浜キャンパス急行・各停／品川・目黒⇔白金 品93',
  },
  teikyo: {
    shuttleUrl: 'https://www.teikyo-u.ac.jp/campus/access',
    shuttleLabel: '帝京大学 構内直通バス（京王・国際興業）',
    shuttleSummary: '高幡不動(高23)・聖蹟桜ヶ丘(桜87)・多摩センター(多16)／王子駅(板橋)',
  },
  fukuoka: {
    shuttleUrl: 'https://www.fukuoka-u.ac.jp/help/map/',
    shuttleLabel: '福岡大学 西鉄バス（12・16・114・140・快速）',
    shuttleSummary: '天神・博多・薬院 ⇔ 福大前・福大正門前（地下鉄七隈線併用可）',
  },
  chibatech: {
    shuttleUrl: 'https://chibatech.ac.jp/about/institute/access/',
    shuttleLabel: '千葉工業大 バス・アクセス（京成バス 津田沼7番）',
    shuttleSummary: '津田沼駅南口7番 ⇔ 千葉工業大学入口（新習志野駅徒歩6分）',
  },
  gakushuin: {
    shuttleUrl: 'https://www.gakushuin.ac.jp/',
    shuttleLabel: '学習院大学 バス・アクセス（都営 池86・目白駅）',
    shuttleSummary: 'JR目白駅徒歩30秒／都営バス 池86（池袋・渋谷 ⇔ 学習院下）',
  },
  kokugakuin: {
    shuttleUrl: 'https://www.kokugakuin.ac.jp/access',
    shuttleLabel: '國學院大學 通学バス（都営バス 学03）',
    shuttleSummary: '渋谷駅東口54番のりば ⇔ 国学院大学前・東四丁目（学03系統）',
  },
  seikei: {
    shuttleUrl: 'https://www.seikei.ac.jp/university/aboutus/accessmap.html',
    shuttleLabel: '成蹊大学 路線バス（関東バス 成蹊学園前）',
    shuttleSummary: '吉祥寺駅北口1・2番のりば（吉50〜54・73・75）⇔ 成蹊学園前',
  },
  shibaura: {
    shuttleUrl: 'https://www.shibaura-it.ac.jp/access/',
    hasDedicatedShuttle: true,
    shuttleLabel: '芝浦工業大 無料シャトル・スクールバス',
    shuttleSummary: '大宮⇔豊洲無料シャトル（月水金）／東大宮駅・岩槻駅⇔大宮学バス',
  },
  meijo: {
    shuttleUrl: 'https://www.meijo-u.ac.jp/about/campus/',
    hasDedicatedShuttle: true,
    shuttleLabel: '名城大学 キャンパス間無料シャトル（天白⇔ドーム前）',
    shuttleSummary: '天白キャンパス ⇔ ナゴヤドーム前 平日シャトル（名城線・鶴舞線）',
  },
  chukyo: {
    shuttleUrl: 'https://www.chukyo-u.ac.jp/information/facility/g2.html',
    hasDedicatedShuttle: true,
    shuttleLabel: '中京大学 無料スクールバス（浄水駅 ⇔ 豊田）',
    shuttleSummary: '名鉄浄水駅 ⇔ 豊田キャンパス（平日約70本）／名古屋⇔豊田連絡便',
  },
  tohokugakuin: {
    shuttleUrl: 'https://www.tohoku-gakuin.ac.jp/access/',
    shuttleLabel: '東北学院大 バス・アクセス（宮城交通・市営バス）',
    shuttleSummary: '泉中央駅4番⇔泉キャンパス／五橋・土樋は地下鉄五橋・愛宕橋駅',
  },
  tus: {
    shuttleUrl: 'https://www.tus.ac.jp/access/',
    shuttleLabel: '東京理科大 バス・アクセス（京成・まめバス）',
    shuttleSummary: '金町駅徒歩8分・京成バス／運河駅徒歩5分・飯田橋徒歩5分',
  },
  toyo: {
    shuttleUrl: 'https://www.toyo.ac.jp/about/introducing/access/',
    shuttleLabel: '東洋大学 路線バス案内（都営 茶51/東43・国際興業）',
    shuttleSummary: '白山（都営 茶51・東43 東洋大学前）／赤羽台（国際興業バス）',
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
