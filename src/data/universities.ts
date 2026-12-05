import universityLogoManifest from '@/data/universityLogoManifest.json';
import type { CampusBoundaryDef, UniversityMaster } from '@/types/komanavi';

const LOGO_MANIFEST = universityLogoManifest as Record<
  string,
  { path: string; source: string; fileTitle?: string; host?: string; color?: string }
>;
const SUBURBAN_CAMPUS_IDS = new Set([
  'tsukuba', 'kyushu', 'hokudai', 'tohoku', 'hiroshima', 'okayama', 'niigata', 'chuo', 'tokai', 'apu',
]);

/** Representative half-year CAP (credit registration upper limit) across all 50 universities */
export const UNIVERSITY_CAP_DEFAULTS: Record<string, number> = {
  ritsumei: 22,
  doshisha: 24,
  kwangaku: 24,
  kansai: 24,
  kyoto: 26,
  osaka: 24,
  kobe: 24,
  omu: 24,
  kindai: 24,
  ryukoku: 24,
  kyotosangyo: 24,
  konan: 24,
  kit: 24,
  kufs: 24,
  kansaigaidai: 24,
  setsunan: 24,
  mukogawa: 24,
  hyogo: 24,
  narawomen: 24,
  shiga: 24,
  utokyo: 30,
  isct: 26,
  hitotsubashi: 24,
  waseda: 24,
  keio: 24,
  sophia: 24,
  tus: 24,
  icu: 21,
  meiji: 24,
  aogaku: 24,
  rikkyo: 24,
  chuo: 24,
  hosei: 24,
  gakushuin: 24,
  nihon: 24,
  toyo: 24,
  komazawa: 24,
  senshu: 24,
  tokai: 24,
  teikyo: 24,
  kanagawa: 24,
  kokushikan: 24,
  meijigakuin: 24,
  seikei: 24,
  seijo: 24,
  musashi: 24,
  kokugakuin: 24,
  shibaura: 24,
  tcu: 24,
  kogakuin: 24,
  dendai: 24,
  chibatech: 24,
  tsukuba: 25,
  chiba: 24,
  ynu: 24,
  tmu: 24,
  yokohamacu: 24,
  tufs: 24,
  ocha: 24,
  uec: 24,
  tuat: 24,
  saitama: 24,
  ibaraki: 24,
  gunma: 24,
  daito: 24,
  obirin: 24,
  tamagawa: 24,
  tsuda: 24,
  twcu: 24,
  jwu: 24,
  hokudai: 26,
  tohoku: 24,
  aiu: 20,
  tohokugakuin: 24,
  hgu: 24,
  nagoya: 24,
  kanazawa: 24,
  niigata: 24,
  nitech: 24,
  shinshu: 24,
  shizuoka: 24,
  nanzan: 24,
  meijo: 24,
  chukyo: 24,
  aichigakuin: 24,
  mie: 24,
  gifu: 24,
  hiroshima: 24,
  okayama: 24,
  yamaguchi: 24,
  ehime: 24,
  kyushu: 26,
  kumamoto: 24,
  nagasaki: 24,
  kagoshima: 24,
  ryukyu: 24,
  kyutech: 24,
  fukuoka: 24,
  seinan: 24,
  apu: 20,
};

export type FacultyCapTrack = 'medical' | 'stem' | 'international' | 'humanities';

export interface StudentCapResult {
  capLimit: number;
  annualCapEstimate: number;
  track: FacultyCapTrack;
  trackLabel: string;
  gradeNum: number;
  basisLabel: string;
  note: string;
}

export function detectFacultyCapTrack(faculty?: string): { track: FacultyCapTrack; label: string } {
  const f = (faculty ?? '').trim();
  if (/(医|歯|薬|看護|保健|獣医|リハビリ|医療)/.test(f)) {
    return { track: 'medical', label: '医歯薬・看護系' };
  }
  if (/(理工|工学|理学|情報|システム|生命|建築|農学|データ|数理|環境都市|化学生命|デザイン工|基礎工|工学域)/.test(f)) {
    return { track: 'stem', label: '理工・情報系' };
  }
  if (/(国際|外国語|グローバル|GLA|SILS|教養学部.*国際|言語)/.test(f)) {
    return { track: 'international', label: '国際・外国語系' };
  }
  return { track: 'humanities', label: '文系・総合系' };
}

export function parseStudentGradeNumber(year?: string): number {
  const raw = (year ?? '').trim();
  const normalized = raw.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
  if (/院|修士|博士|M[12]|D[1-3]/i.test(normalized)) return 5;
  const m = normalized.match(/([1-6])/);
  if (m) return Number(m[1]);
  return 2;
}

type GradeCapCurve = [number, number, number, number]; // [1年, 2年, 3年, 4年+]

const UNI_TRACK_GRADE_CAP: Record<string, Partial<Record<FacultyCapTrack, GradeCapCurve>>> = {
  ritsumei: {
    humanities: [20, 22, 24, 24],
    stem: [22, 22, 24, 24],
    international: [20, 22, 22, 24],
    medical: [24, 26, 26, 26],
  },
  doshisha: {
    humanities: [22, 22, 24, 24],
    stem: [24, 24, 24, 24],
    international: [22, 22, 24, 24],
    medical: [24, 26, 26, 26],
  },
  kwangaku: {
    humanities: [22, 22, 24, 24],
    stem: [24, 24, 24, 24],
    international: [22, 22, 24, 24],
    medical: [24, 26, 26, 26],
  },
  kansai: {
    humanities: [22, 22, 24, 24],
    stem: [24, 24, 24, 24],
    international: [22, 22, 24, 24],
    medical: [24, 26, 26, 26],
  },
  utokyo: {
    humanities: [30, 30, 26, 26],
    stem: [30, 30, 26, 28],
    international: [30, 30, 26, 26],
    medical: [30, 30, 28, 30],
  },
  kyoto: {
    humanities: [24, 26, 26, 26],
    stem: [26, 26, 26, 28],
    international: [24, 26, 26, 26],
    medical: [28, 28, 30, 30],
  },
  osaka: {
    humanities: [24, 24, 24, 26],
    stem: [24, 26, 26, 26],
    international: [24, 24, 24, 26],
    medical: [26, 28, 28, 28],
  },
  kobe: {
    humanities: [22, 24, 24, 24],
    stem: [24, 24, 26, 26],
    international: [22, 24, 24, 24],
    medical: [26, 28, 28, 28],
  },
  waseda: {
    humanities: [20, 22, 24, 24],
    stem: [24, 24, 24, 26],
    international: [20, 22, 22, 24],
    medical: [24, 26, 26, 26],
  },
  keio: {
    humanities: [22, 22, 24, 24],
    stem: [24, 24, 24, 26],
    international: [22, 24, 24, 24],
    medical: [26, 28, 28, 28],
  },
  sophia: {
    humanities: [22, 24, 25, 25],
    stem: [24, 24, 25, 25],
    international: [22, 24, 25, 25],
    medical: [24, 26, 26, 26],
  },
  isct: {
    humanities: [24, 24, 26, 26],
    stem: [24, 26, 26, 26],
    international: [24, 24, 26, 26],
    medical: [26, 28, 28, 28],
  },
  tus: {
    humanities: [22, 24, 24, 24],
    stem: [24, 24, 26, 26],
    international: [22, 24, 24, 24],
    medical: [26, 26, 28, 28],
  },
  icu: {
    humanities: [20, 21, 21, 22],
    stem: [20, 21, 22, 22],
    international: [20, 21, 21, 22],
    medical: [21, 22, 22, 22],
  },
  apu: {
    humanities: [18, 20, 20, 22],
    stem: [18, 20, 20, 22],
    international: [18, 20, 20, 22],
    medical: [20, 22, 22, 22],
  },
  aiu: {
    humanities: [18, 20, 20, 22],
    stem: [18, 20, 20, 22],
    international: [18, 20, 20, 22],
    medical: [20, 22, 22, 22],
  },
  meiji: {
    humanities: [22, 24, 24, 24],
    stem: [24, 24, 24, 26],
    international: [22, 24, 24, 24],
    medical: [24, 26, 26, 26],
  },
  aogaku: {
    humanities: [22, 24, 24, 24],
    stem: [24, 24, 24, 26],
    international: [22, 24, 24, 24],
    medical: [24, 26, 26, 26],
  },
  rikkyo: {
    humanities: [22, 24, 24, 24],
    stem: [24, 24, 24, 26],
    international: [22, 24, 24, 24],
    medical: [24, 26, 26, 26],
  },
  chuo: {
    humanities: [22, 24, 24, 24],
    stem: [24, 24, 24, 26],
    international: [22, 24, 24, 24],
    medical: [24, 26, 26, 26],
  },
  hosei: {
    humanities: [22, 22, 24, 24],
    stem: [24, 24, 24, 26],
    international: [22, 22, 24, 24],
    medical: [24, 26, 26, 26],
  },
  tsukuba: {
    humanities: [22, 24, 25, 25],
    stem: [24, 25, 25, 26],
    international: [22, 24, 25, 25],
    medical: [26, 28, 28, 28],
  },
};

export function getDefaultCapForUniversity(nameOrId: string): number {
  const meta = UNIVERSITY_BY_NAME[nameOrId] ?? UNIVERSITIES.find((u) => u.id === nameOrId);
  if (!meta) return 24;
  return UNIVERSITY_CAP_DEFAULTS[meta.id] ?? meta.capLimit ?? 24;
}

/**
 * Computes half-year credit CAP considering University × Faculty Track × Grade (1年〜4年+).
 * Graduate students receive a lighter course cap (typically 16〜18 credits/term).
 */
export function getSemesterCapForStudent(
  nameOrId: string,
  faculty?: string,
  year?: string
): StudentCapResult {
  const meta = getUniversityMeta(nameOrId);
  const { track, label: trackLabel } = detectFacultyCapTrack(faculty);
  const gradeNum = parseStudentGradeNumber(year);
  const gradeLabel = gradeNum >= 5 ? '大学院' : `${Math.min(6, Math.max(1, gradeNum))}年次`;

  if (gradeNum >= 5) {
    return {
      capLimit: 18,
      annualCapEstimate: 36,
      track,
      trackLabel,
      gradeNum,
      basisLabel: `${meta.shortName} · 大学院基準`,
      note: '大学院研究科の標準半期履修目安（18単位）を自動設定しています。',
    };
  }

  const gradeIdx = Math.min(3, Math.max(0, gradeNum - 1));
  const customCurve = UNI_TRACK_GRADE_CAP[meta.id]?.[track];

  let capLimit: number;
  if (customCurve) {
    capLimit = customCurve[gradeIdx];
  } else {
    const base = UNIVERSITY_CAP_DEFAULTS[meta.id] ?? meta.capLimit ?? 24;
    const trackDelta =
      track === 'medical' ? 4 : track === 'stem' ? 0 : track === 'international' ? -2 : 0;
    const gradeDelta = gradeNum === 1 ? -2 : gradeNum >= 3 ? 0 : -1;
    capLimit = Math.max(16, Math.min(34, base + trackDelta + gradeDelta));
  }

  const facultySnippet = faculty?.trim() ? faculty.trim().replace(/学部$/, '') : trackLabel;
  return {
    capLimit,
    annualCapEstimate: capLimit * 2,
    track,
    trackLabel,
    gradeNum,
    basisLabel: `${meta.shortName} · ${facultySnippet} · ${gradeLabel}基準`,
    note: `大学・学部系統（${trackLabel}）・${gradeLabel}の履修規定をもとに半期${capLimit}単位（年間目安${capLimit * 2}単位）を自動算出しました。GPA優秀特例・教職課程等は手動で上書き可能です。`,
  };
}

/** Helper to generate an approximate campus boundary polygon around a center coordinate */
function rectCampus(
  code: string,
  name: string,
  station: string,
  lat: number,
  lng: number,
  halfLat = 0.0024,
  halfLng = 0.0032
): CampusBoundaryDef {
  return {
    code,
    name,
    station,
    roadMain: `${name}メイン通り`,
    roadSub: `${station}通り`,
    riverName: 'キャンパス周辺',
    center: [lat, lng],
    boundary: [
      [lat + halfLat, lng - halfLng],
      [lat + halfLat, lng + halfLng * 0.88],
      [lat - halfLat * 0.9, lng + halfLng],
      [lat - halfLat, lng - halfLng * 0.92],
    ],
  };
}

export const RITSUMEI_CAMPUSES: CampusBoundaryDef[] = [
  {
    code: 'kinugasa',
    name: '衣笠',
    station: '北野白梅町駅',
    roadMain: 'きぬかけの路',
    roadSub: '西大路通',
    riverName: '紙屋川',
    center: [35.0324, 135.7243],
    // Irregular quadrilateral matching Ritsumeikan Kinugasa campus perimeter
    boundary: [
      [35.0344, 135.7213],
      [35.0346, 135.7269],
      [35.0318, 135.7274],
      [35.0301, 135.7254],
      [35.0303, 135.7216],
    ],
  },
  {
    code: 'bkc',
    name: 'BKC',
    station: '南草津駅',
    roadMain: 'かがやき通り',
    roadSub: '立命館アベニュー',
    riverName: '狼川',
    center: [34.9822, 135.9635],
    boundary: [
      [34.9855, 135.9592],
      [34.9852, 135.9678],
      [34.9794, 135.9672],
      [34.9791, 135.9598],
    ],
  },
  {
    code: 'oic',
    name: 'OIC',
    station: 'JR茨木駅',
    roadMain: '府道14号線',
    roadSub: 'いばらき桜通り',
    riverName: '元茨木川緑地',
    center: [34.8101, 135.5612],
    boundary: [
      [34.8122, 135.5586],
      [34.8121, 135.5639],
      [34.8081, 135.5637],
      [34.8082, 135.5587],
    ],
  },
];

type UniSeedTuple = [
  id: string,
  name: string,
  shortName: string,
  domain: string,
  mono: string,
  region: UniversityMaster['region'],
  tier: UniversityMaster['tier'],
  gpaScale: UniversityMaster['gpaScale'],
  lat: number,
  lng: number,
  station: string,
  logoPath?: string
];

const EXTRA_UNIVERSITIES: UniSeedTuple[] = [
  // 関西 (Kansai Featured + Top + Large)
  ['doshisha', '同志社大学', '同志社', '@mail.doshisha.ac.jp', 'D', '関西', 'both', '4.0', 35.0298, 135.7608, '今出川駅', '/assets/universities/doshisha.svg'],
  ['kwangaku', '関西学院大学', '関学', '@kwansei.ac.jp', 'K', '関西', 'both', '4.0', 34.7697, 135.3447, '甲東園駅', '/assets/universities/kwangaku.svg'],
  ['kansai', '関西大学', '関大', '@kansai-u.ac.jp', 'K', '関西', 'both', '4.0', 34.7738, 135.5105, '関大前駅', '/assets/universities/kansai.svg'],
  ['kyoto', '京都大学', '京大', '@kyoto-u.ac.jp', '京', '関西', 'top', '4.0', 35.0262, 135.7808, '出町柳駅'],
  ['osaka', '大阪大学', '阪大', '@ecs.osaka-u.ac.jp', '阪', '関西', 'both', '4.0', 34.8226, 135.5245, '阪大病院前駅'],
  ['kobe', '神戸大学', '神大', '@stu.kobe-u.ac.jp', '神', '関西', 'top', '4.3', 34.7258, 135.2353, '六甲駅'],
  ['omu', '大阪公立大学', '大阪公大', '@omu.ac.jp', '公', '関西', 'both', '4.3', 34.5469, 135.5059, '中百舌鳥駅'],
  ['kindai', '近畿大学', '近大', '@kindai.ac.jp', '近', '関西', 'large', '4.0', 34.6512, 135.5882, '長瀬駅'],
  ['ryukoku', '龍谷大学', '龍谷', '@mail.ryukoku.ac.jp', '龍', '関西', 'large', '4.0', 34.9636, 135.7679, '龍谷大前深草駅'],
  ['kyotosangyo', '京都産業大学', '京産', '@cc.kyoto-su.ac.jp', '産', '関西', 'large', '4.0', 35.0695, 135.7563, '上賀茂神社前'],
  ['konan', '甲南大学', '甲南', '@konan-u.ac.jp', '甲', '関西', 'large', '4.0', 34.7294, 135.2683, '摂津本山駅'],
  ['kit', '京都工芸繊維大学', '京工繊', '@kit.ac.jp', '繊', '関西', 'top', '4.0', 35.0496, 135.7825, '松ヶ崎駅'],
  ['kufs', '京都外国語大学', '京外大', '@kufs.ac.jp', '外', '関西', 'top', '4.0', 35.0031, 135.7161, '西院駅'],
  ['kansaigaidai', '関西外国語大学', '関西外大', '@kansaigaidai.ac.jp', '外', '関西', 'large', '4.0', 34.8191, 135.6619, '枚方市駅'],
  ['setsunan', '摂南大学', '摂南', '@setsunan.ac.jp', '摂', '関西', 'large', '4.0', 34.7647, 135.6033, '寝屋川市駅'],
  ['mukogawa', '武庫川女子大学', '武庫女', '@mukogawa-u.ac.jp', '武', '関西', 'large', '4.0', 34.7165, 135.3679, '鳴尾・武庫川女子大前駅'],
  ['hyogo', '兵庫県立大学', '兵県大', '@u-hyogo.ac.jp', '兵', '関西', 'top', '4.0', 34.6778, 135.0597, '学園都市駅'],
  ['narawomen', '奈良女子大学', '奈良女', '@cc.nara-wu.ac.jp', '奈', '関西', 'top', '4.0', 34.6873, 135.8294, '近鉄奈良駅'],
  ['shiga', '滋賀大学', '滋賀大', '@st.shiga-u.ac.jp', '滋', '関西', 'top', '4.0', 35.2804, 136.2454, '彦根駅'],

  // 関東 (Kanto Top + Large)
  ['utokyo', '東京大学', '東大', '@g.ecc.u-tokyo.ac.jp', '東', '関東', 'top', '4.0', 35.7127, 139.762, '本郷三丁目駅'],
  ['isct', '東京科学大学', '科学大', '@m.isct.ac.jp', '科', '関東', 'top', '4.0', 35.6048, 139.6837, '大岡山駅'],
  ['hitotsubashi', '一橋大学', '一橋', '@g.hit-u.ac.jp', '一', '関東', 'top', '4.0', 35.6939, 139.4426, '国立駅'],
  ['waseda', '早稲田大学', '早稲田', '@akane.waseda.jp', 'W', '関東', 'both', '4.0', 35.709, 139.7195, '早稲田駅'],
  ['keio', '慶應義塾大学', '慶應', '@keio.jp', '慶', '関東', 'both', '4.0', 35.649, 139.7429, '三田駅'],
  ['sophia', '上智大学', '上智', '@eagle.sophia.ac.jp', '上', '関東', 'top', '4.0', 35.6836, 139.7318, '四ツ谷駅'],
  ['tus', '東京理科大学', '理科大', '@ed.tus.ac.jp', '理', '関東', 'both', '4.0', 35.6994, 139.7414, '飯田橋駅'],
  ['icu', '国際基督教大学', 'ICU', '@icu.ac.jp', 'I', '関東', 'top', '4.0', 35.6865, 139.5301, '武蔵境駅'],
  ['meiji', '明治大学', '明治', '@meiji.ac.jp', 'M', '関東', 'both', '4.0', 35.6974, 139.7615, '御茶ノ水駅'],
  ['aogaku', '青山学院大学', '青学', '@aoyama.jp', 'A', '関東', 'both', '4.0', 35.6606, 139.7104, '表参道駅'],
  ['rikkyo', '立教大学', '立教', '@rikkyo.ac.jp', '立', '関東', 'both', '4.0', 35.7297, 139.7031, '池袋駅'],
  ['chuo', '中央大学', '中央', '@g.chuo-u.ac.jp', 'C', '関東', 'both', '4.0', 35.6426, 139.4029, '中央大学・明星大学駅'],
  ['hosei', '法政大学', '法政', '@stu.hosei.ac.jp', '法', '関東', 'both', '4.0', 35.696, 139.7415, '市ケ谷駅'],
  ['gakushuin', '学習院大学', '学習院', '@gakushuin.ac.jp', '学', '関東', 'top', '4.0', 35.7169, 139.7099, '目白駅'],
  ['nihon', '日本大学', '日大', '@nihon-u.ac.jp', '日', '関東', 'large', '4.0', 35.6968, 139.7623, '水道橋駅'],
  ['toyo', '東洋大学', '東洋', '@toyo.jp', '東', '関東', 'large', '4.0', 35.7224, 139.7495, '白山駅'],
  ['komazawa', '駒澤大学', '駒澤', '@komazawa-u.ac.jp', '駒', '関東', 'large', '4.0', 35.6295, 139.6592, '駒沢大学駅'],
  ['senshu', '専修大学', '専修', '@senshu-u.jp', '専', '関東', 'large', '4.0', 35.6973, 139.7547, '神保町駅'],
  ['tokai', '東海大学', '東海', '@tokai.ac.jp', '海', '関東', 'large', '4.0', 35.3636, 139.2725, '東海大学前駅'],
  ['teikyo', '帝京大学', '帝京', '@teikyo-u.ac.jp', '帝', '関東', 'large', '4.0', 35.6317, 139.4237, '高幡不動駅'],
  ['kanagawa', '神奈川大学', '神大', '@kanagawa-u.ac.jp', '神', '関東', 'large', '4.0', 35.485, 139.6197, '白楽駅'],
  ['kokushikan', '国士舘大学', '国士舘', '@kokushikan.ac.jp', '国', '関東', 'large', '4.0', 35.647, 139.6552, '梅ヶ丘駅'],
  ['meijigakuin', '明治学院大学', '明学', '@mail.meijigakuin.ac.jp', '明', '関東', 'large', '4.0', 35.6368, 139.7318, '白金台駅'],
  ['seikei', '成蹊大学', '成蹊', '@st.seikei.ac.jp', '蹊', '関東', 'top', '4.0', 35.7145, 139.5736, '吉祥寺駅'],
  ['seijo', '成城大学', '成城', '@seijo.ac.jp', '城', '関東', 'top', '4.0', 35.6427, 139.5999, '成城学園前駅'],
  ['musashi', '武蔵大学', '武蔵', '@cc.musashi.ac.jp', '武', '関東', 'top', '4.0', 35.7366, 139.6716, '江古田駅'],
  ['kokugakuin', '國學院大學', '國學院', '@kokugakuin.ac.jp', '國', '関東', 'large', '4.0', 35.6548, 139.7097, '渋谷駅'],
  ['shibaura', '芝浦工業大学', '芝浦工', '@shibaura-it.ac.jp', '芝', '関東', 'both', '4.0', 35.6606, 139.7948, '豊洲駅'],
  ['tcu', '東京都市大学', '都市大', '@tcu.ac.jp', '都', '関東', 'large', '4.0', 35.6036, 139.6352, '尾山台駅'],
  ['kogakuin', '工学院大学', '工学院', '@g.kogakuin.jp', '工', '関東', 'large', '4.0', 35.6914, 139.696, '新宿駅'],
  ['dendai', '東京電機大学', '電大', '@ms.dendai.ac.jp', '電', '関東', 'large', '4.0', 35.7484, 139.8065, '北千住駅'],
  ['chibatech', '千葉工業大学', '千葉工', '@s.chibakoudai.jp', '千', '関東', 'large', '4.0', 35.6897, 140.0209, '津田沼駅'],
  ['tsukuba', '筑波大学', '筑波', '@u.tsukuba.ac.jp', '筑', '関東', 'top', '4.3', 36.1095, 140.1016, 'つくば駅'],
  ['chiba', '千葉大学', '千葉大', '@chiba-u.jp', '千', '関東', 'top', '4.0', 35.6272, 140.1035, '西千葉駅'],
  ['ynu', '横浜国立大学', '横国', '@ynu.jp', '横', '関東', 'top', '4.0', 35.4737, 139.5914, '羽沢横浜国大駅'],
  ['tmu', '東京都立大学', '都立大', '@ed.tmu.ac.jp', '都', '関東', 'top', '4.0', 35.6197, 139.3812, '南大沢駅'],
  ['yokohamacu', '横浜市立大学', '横市', '@yokohama-cu.ac.jp', '市', '関東', 'top', '4.0', 35.3335, 139.618, '金沢八景駅'],
  ['tufs', '東京外国語大学', '東外大', '@tufs.ac.jp', '外', '関東', 'top', '4.0', 35.6736, 139.5194, '多磨駅'],
  ['ocha', 'お茶の水女子大学', 'お茶大', '@ocha.ac.jp', '茶', '関東', 'top', '4.0', 35.7183, 139.731, '茗荷谷駅'],
  ['uec', '電気通信大学', '電通大', '@gl.cc.uec.ac.jp', '電', '関東', 'top', '4.0', 35.6562, 139.5439, '調布駅'],
  ['tuat', '東京農工大学', '農工大', '@st.go.tuat.ac.jp', '農', '関東', 'top', '4.0', 35.6992, 139.5174, '東小金井駅'],
  ['saitama', '埼玉大学', '埼大', '@ms.saitama-u.ac.jp', '埼', '関東', 'top', '4.0', 35.8623, 139.6075, '南与野駅'],
  ['ibaraki', '茨城大学', '茨大', '@vc.ibaraki.ac.jp', '茨', '関東', 'top', '4.0', 36.402, 140.4437, '水戸駅'],
  ['gunma', '群馬大学', '群大', '@gunma-u.ac.jp', '群', '関東', 'top', '4.0', 36.4307, 139.0443, '前橋駅'],
  ['daito', '大東文化大学', '大東文化', '@ic.daito.ac.jp', '大', '関東', 'large', '4.0', 35.7745, 139.6542, '高島平駅'],
  ['obirin', '桜美林大学', '桜美林', '@obirin.ac.jp', '桜', '関東', 'large', '4.0', 35.5738, 139.4063, '淵野辺駅'],
  ['tamagawa', '玉川大学', '玉川', '@tamagawa.jp', '玉', '関東', 'large', '4.0', 35.5686, 139.4659, '玉川学園前駅'],
  ['tsuda', '津田塾大学', '津田塾', '@tsuda.ac.jp', '津', '関東', 'top', '4.0', 35.7243, 139.4573, '鷹の台駅'],
  ['twcu', '東京女子大学', '東女', '@twcu.ac.jp', '女', '関東', 'top', '4.0', 35.7145, 139.5897, '西荻窪駅'],
  ['jwu', '日本女子大学', 'ポンジョ', '@jwu.ac.jp', '日', '関東', 'top', '4.0', 35.7161, 139.7212, '目白駅'],

  // 北海道・東北
  ['hokudai', '北海道大学', '北大', '@eis.hokudai.ac.jp', '北', '北海道・東北', 'both', '4.3', 43.0715, 141.3414, '札幌駅'],
  ['tohoku', '東北大学', '東北大', '@dc.tohoku.ac.jp', '東', '北海道・東北', 'both', '4.0', 38.2546, 140.8406, '川内駅'],
  ['aiu', '国際教養大学', 'AIU', '@gl.aiu.ac.jp', 'A', '北海道・東北', 'top', '4.0', 39.6263, 140.1932, '和田駅'],
  ['tohokugakuin', '東北学院大学', '東北学院', '@mail.tohoku-gakuin.ac.jp', '学', '北海道・東北', 'large', '4.0', 38.2528, 140.8758, '五橋駅'],
  ['hgu', '北海学園大学', '北海学園', '@hgu.jp', '北', '北海道・東北', 'large', '4.0', 43.0472, 141.3694, '学園前駅'],

  // 中部・北陸
  ['nagoya', '名古屋大学', '名大', '@s.thers.ac.jp', '名', '中部・北陸', 'top', '4.3', 35.1544, 136.9665, '名古屋大学駅'],
  ['kanazawa', '金沢大学', '金大', '@stu.kanazawa-u.ac.jp', '金', '中部・北陸', 'top', '4.0', 36.5446, 136.7097, '金沢駅'],
  ['niigata', '新潟大学', '新大', '@cc.niigata-u.ac.jp', '新', '中部・北陸', 'top', '4.0', 37.8682, 138.9422, '新潟大学前駅'],
  ['nitech', '名古屋工業大学', '名工大', '@stn.nitech.ac.jp', '工', '中部・北陸', 'top', '4.0', 35.1573, 136.9255, '鶴舞駅'],
  ['shinshu', '信州大学', '信大', '@shinshu-u.ac.jp', '信', '中部・北陸', 'top', '4.0', 36.2504, 137.9806, '松本駅'],
  ['shizuoka', '静岡大学', '静大', '@shizuoka.ac.jp', '静', '中部・北陸', 'top', '4.0', 34.9662, 138.4317, '静岡駅'],
  ['nanzan', '南山大学', '南山', '@nanzan-u.ac.jp', '南', '中部・北陸', 'top', '4.0', 35.1489, 136.9647, '八事日赤駅'],
  ['meijo', '名城大学', '名城', '@ccmailg.meijo-u.ac.jp', '城', '中部・北陸', 'large', '4.0', 35.1342, 136.976, '塩釜口駅'],
  ['chukyo', '中京大学', '中京', '@m.chukyo-u.ac.jp', '中', '中部・北陸', 'large', '4.0', 35.1381, 136.9652, '八事駅'],
  ['aichigakuin', '愛知学院大学', '愛院大', '@dpc.agu.ac.jp', '愛', '中部・北陸', 'large', '4.0', 35.1649, 137.0398, '日進駅'],
  ['mie', '三重大学', '三重大', '@m.mie-u.ac.jp', '三', '中部・北陸', 'top', '4.0', 34.7453, 136.5245, '江戸橋駅'],
  ['gifu', '岐阜大学', '岐大', '@s.gifu-u.ac.jp', '岐', '中部・北陸', 'top', '4.0', 35.464, 136.7376, '岐阜駅'],

  // 中国・四国
  ['hiroshima', '広島大学', '広大', '@hiroshima-u.ac.jp', '広', '中国・四国', 'top', '4.0', 34.402, 132.7128, '西条駅'],
  ['okayama', '岡山大学', '岡大', '@s.okayama-u.ac.jp', '岡', '中国・四国', 'top', '4.0', 34.6873, 133.922, '法界院駅'],
  ['yamaguchi', '山口大学', '山大', '@yamaguchi-u.ac.jp', '山', '中国・四国', 'top', '4.0', 34.1481, 131.468, '湯田温泉駅'],
  ['ehime', '愛媛大学', '愛大', '@mails.cc.ehime-u.ac.jp', '媛', '中国・四国', 'top', '4.0', 33.8501, 132.7716, '赤十字病院前駅'],

  // 九州・沖縄
  ['kyushu', '九州大学', '九大', '@s.kyushu-u.ac.jp', '九', '九州・沖縄', 'both', '4.0', 33.596, 130.2192, '九大学研都市駅'],
  ['kumamoto', '熊本大学', '熊大', '@st.kumamoto-u.ac.jp', '熊', '九州・沖縄', 'top', '4.0', 32.8131, 130.7276, '黒髪町駅'],
  ['nagasaki', '長崎大学', '長大', '@ms.nagasaki-u.ac.jp', '長', '九州・沖縄', 'top', '4.0', 32.7859, 129.8654, '長崎大学駅'],
  ['kagoshima', '鹿児島大学', '鹿大', '@kadai.jp', '鹿', '九州・沖縄', 'top', '4.0', 31.5714, 130.5453, '唐湊駅'],
  ['ryukyu', '琉球大学', '琉大', '@ie.u-ryukyu.ac.jp', '琉', '九州・沖縄', 'top', '4.0', 26.2504, 127.7676, 'てだこ浦西駅'],
  ['kyutech', '九州工業大学', '九工大', '@mail.kyutech.jp', '工', '九州・沖縄', 'top', '4.0', 33.8935, 130.8404, '九州工大前駅'],
  ['fukuoka', '福岡大学', '福大', '@cis.fukuoka-u.ac.jp', '福', '九州・沖縄', 'large', '4.0', 33.5486, 130.363, '福大前駅'],
  ['seinan', '西南学院大学', '西南', '@seinan-gu.ac.jp', '西', '九州・沖縄', 'top', '4.0', 33.5831, 130.3516, '西新駅'],
  ['apu', '立命館アジア太平洋大学', 'APU', '@apu.ac.jp', 'A', '九州・沖縄', 'top', '5.0', 33.3383, 131.4666, '別府駅'],
];

export const UNIVERSITIES: UniversityMaster[] = [
  {
    id: 'ritsumei',
    name: '立命館大学',
    shortName: '立命館',
    domain: '@ed.ritsumei.ac.jp',
    mono: 'R',
    region: '関西',
    tier: 'both',
    gpaScale: '5.0',
    capLimit: UNIVERSITY_CAP_DEFAULTS.ritsumei ?? 22,
    logoPath: LOGO_MANIFEST.ritsumei?.path ?? '/assets/universities/ritsumei.svg',
    campusRadiusMode: 'urban',
    campuses: RITSUMEI_CAMPUSES,
  },
  ...EXTRA_UNIVERSITIES.map(
    ([id, name, shortName, domain, mono, region, tier, gpaScale, lat, lng, station, logoPath]): UniversityMaster => ({
      id,
      name,
      shortName,
      domain,
      mono,
      region,
      tier,
      gpaScale,
      capLimit: UNIVERSITY_CAP_DEFAULTS[id] ?? 24,
      logoPath: LOGO_MANIFEST[id]?.path ?? logoPath,
      campusRadiusMode: SUBURBAN_CAMPUS_IDS.has(id) ? 'suburban' : 'urban',
      campuses: [rectCampus(`${id}-main`, 'メイン', station, lat, lng)],
    })
  ),
];

export const UNIVERSITY_BY_NAME: Record<string, UniversityMaster> = Object.fromEntries(
  UNIVERSITIES.map((u) => [u.name, u])
);

export const FEATURED_UNIVERSITIES: UniversityMaster[] = [
  UNIVERSITY_BY_NAME['立命館大学'],
  UNIVERSITY_BY_NAME['同志社大学'],
  UNIVERSITY_BY_NAME['関西学院大学'],
  UNIVERSITY_BY_NAME['関西大学'],
];

const TOP30_IDS = [
  'utokyo', 'kyoto', 'osaka', 'tohoku', 'nagoya', 'kyushu', 'hokudai', 'isct', 'hitotsubashi', 'kobe',
  'tsukuba', 'chiba', 'ynu', 'hiroshima', 'tmu', 'omu',
  'waseda', 'keio', 'sophia', 'tus', 'icu',
  'meiji', 'aogaku', 'rikkyo', 'chuo', 'hosei',
  'doshisha', 'ritsumei', 'kwangaku', 'kansai',
];

export const TOP30_UNIVERSITIES: UniversityMaster[] = TOP30_IDS
  .map((id) => UNIVERSITIES.find((u) => u.id === id))
  .filter((u): u is UniversityMaster => Boolean(u));

export const UNIVERSITY_CATALOG_ID_ALIASES: Record<string, string> = {
  ritsumeikan: 'ritsumei',
  aoyama: 'aogaku',
  kwansei: 'kwangaku',
  tokyo: 'utokyo',
  todai: 'utokyo',
  kyodai: 'kyoto',
  handai: 'osaka',
  titech: 'isct',
};

const UNIVERSITY_REVERSE_ALIASES: Record<string, string[]> = Object.entries(
  UNIVERSITY_CATALOG_ID_ALIASES
).reduce<Record<string, string[]>>((acc, [alias, canonical]) => {
  acc[canonical] = [...(acc[canonical] ?? []), alias];
  return acc;
}, {});

export function normalizeUniversityCatalogId(nameOrId: string): string {
  const raw = (nameOrId || '').trim();
  if (!raw) return 'ritsumei';
  const lower = raw.toLowerCase();
  const aliased = UNIVERSITY_CATALOG_ID_ALIASES[lower] ?? lower;
  const byName = UNIVERSITY_BY_NAME[raw];
  if (byName) return byName.id;
  const byId = UNIVERSITIES.find((u) => u.id === aliased);
  if (byId) return byId.id;
  return aliased || 'ritsumei';
}

export function getUniversityCatalogAliasIds(nameOrId: string): string[] {
  const canonical = normalizeUniversityCatalogId(nameOrId);
  const aliases = UNIVERSITY_REVERSE_ALIASES[canonical] ?? [];
  return Array.from(new Set([canonical, ...aliases]));
}

export function getUniversityMeta(nameOrId: string): UniversityMaster {
  const raw = (nameOrId || '').trim();
  const aliased = UNIVERSITY_CATALOG_ID_ALIASES[raw.toLowerCase()] ?? raw;
  return (
    UNIVERSITY_BY_NAME[raw] ??
    UNIVERSITIES.find((u) => u.id === raw || u.id === aliased) ??
    UNIVERSITIES[0]
  );
}

const UNI_PREFECTURE_BY_ID: Record<string, string> = {
  // 関西
  osaka: '大阪府',
  omu: '大阪府',
  kindai: '大阪府',
  kansaigaidai: '大阪府',
  setsunan: '大阪府',
  kobe: '兵庫県',
  kwangaku: '兵庫県',
  konan: '兵庫県',
  mukogawa: '兵庫県',
  hyogo: '兵庫県',
  narawomen: '奈良県',
  shiga: '滋賀県',
  // 関東
  tokai: '神奈川県',
  kanagawa: '神奈川県',
  ynu: '神奈川県',
  yokohamacu: '神奈川県',
  chibatech: '千葉県',
  chiba: '千葉県',
  tsukuba: '茨城県',
  ibaraki: '茨城県',
  saitama: '埼玉県',
  gunma: '群馬県',
  // 北海道・東北
  hokudai: '北海道',
  hgu: '北海道',
  tohoku: '宮城県',
  tohokugakuin: '宮城県',
  aiu: '秋田県',
  // 中部
  kanazawa: '石川県',
  niigata: '新潟県',
  shinshu: '長野県',
  shizuoka: '静岡県',
  mie: '三重県',
  gifu: '岐阜県',
  // 中国・四国
  hiroshima: '広島県',
  okayama: '岡山県',
  yamaguchi: '山口県',
  ehime: '愛媛県',
  // 九州・沖縄
  kumamoto: '熊本県',
  nagasaki: '長崎県',
  kagoshima: '鹿児島県',
  ryukyu: '沖縄県',
  apu: '大分県',
};

/** Maps the user's university to its PREFECTURE_REGION_GROUPS region & default prefecture */
export function getDefaultHomeLocationForUniversity(nameOrId: string): {
  region: string;
  prefecture: string;
} {
  const meta = getUniversityMeta(nameOrId);
  const regionMap: Record<UniversityMaster['region'], string> = {
    '関東': '関東',
    '関西': '関西',
    '北海道・東北': '北海道・東北',
    '中部・北陸': '中部',
    '中国・四国': '中国・四国',
    '九州・沖縄': '九州・沖縄',
  };
  const fallbackPrefByRegion: Record<UniversityMaster['region'], string> = {
    '関東': '東京都',
    '関西': '京都府',
    '北海道・東北': '北海道',
    '中部・北陸': '愛知県',
    '中国・四国': '広島県',
    '九州・沖縄': '福岡県',
  };
  return {
    region: regionMap[meta.region] || '関東',
    prefecture: UNI_PREFECTURE_BY_ID[meta.id] || fallbackPrefByRegion[meta.region] || '東京都',
  };
}

export function searchUniversities(query: string): UniversityMaster[] {
  const q = query.trim().toLowerCase();
  if (!q) return UNIVERSITIES;
  return UNIVERSITIES.filter(
    (u) =>
      u.name.toLowerCase().includes(q) ||
      u.shortName.toLowerCase().includes(q) ||
      u.domain.toLowerCase().includes(q) ||
      u.region.toLowerCase().includes(q)
  );
}

export function searchTop30Universities(query: string): UniversityMaster[] {
  const q = query.trim().toLowerCase();
  if (!q) return TOP30_UNIVERSITIES;
  return TOP30_UNIVERSITIES.filter(
    (u) =>
      u.name.toLowerCase().includes(q) ||
      u.shortName.toLowerCase().includes(q) ||
      u.domain.toLowerCase().includes(q) ||
      u.region.toLowerCase().includes(q)
  );
}

/** Looks up any pre-seeded Waitlist university (the remaining ~70 out of 100 master universities) */
export function findWaitlistedMasterUniversity(query: string): UniversityMaster | null {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  const topSet = new Set(TOP30_UNIVERSITIES.map((u) => u.id));
  return (
    UNIVERSITIES.find(
      (u) =>
        !topSet.has(u.id) &&
        (u.name.toLowerCase().includes(q) ||
          u.shortName.toLowerCase().includes(q) ||
          u.domain.toLowerCase().includes(q))
    ) ?? null
  );
}
