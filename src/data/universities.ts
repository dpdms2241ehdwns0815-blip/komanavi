import universityManifest from '../../data/univ_v2_55_manifest.json' with { type: 'json' };
import universityLogoManifest from './universityLogoManifest.json' with { type: 'json' };
import type { CampusBoundaryDef, UniversityMaster } from '@/types/komanavi';

const LOGO_MANIFEST = universityLogoManifest as Record<
  string,
  { path: string; source: string; fileTitle?: string; host?: string; color?: string }
>;
const SUBURBAN_CAMPUS_IDS = new Set([
  'tsukuba', 'kyushu', 'hokudai', 'tohoku', 'hiroshima', 'okayama', 'niigata', 'chuo',
]);

/** Representative half-year CAP (credit registration upper limit) for supported universities */
export const UNIVERSITY_CAP_DEFAULTS: Record<string, number> = {
  ritsumei: 22,
  doshisha: 24,
  kwangaku: 24,
  kansai: 24,
  kyoto: 26,
  osaka: 24,
  kobe: 24,
  kindai: 24,
  ryukoku: 24,
  kyotosangyo: 24,
  konan: 24,
  utokyo: 30,
  isct: 26,
  hitotsubashi: 24,
  waseda: 24,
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
  teikyo: 24,
  meijigakuin: 24,
  seikei: 24,
  kokugakuin: 24,
  shibaura: 24,
  chibatech: 24,
  tsukuba: 25,
  chiba: 24,
  ynu: 24,
  tmu: 24,
  tufs: 24,
  ocha: 24,
  hokudai: 26,
  tohoku: 24,
  tohokugakuin: 24,
  nagoya: 24,
  kanazawa: 24,
  niigata: 24,
  shinshu: 24,
  meijo: 24,
  chukyo: 24,
  hiroshima: 24,
  okayama: 24,
  kyushu: 26,
  kumamoto: 24,
  kagoshima: 24,
  fukuoka: 24,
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
  const meta = getSupportedUniversity(nameOrId);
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

type CampusSeed = [id: string, lat: number, lng: number, station: string, logoPath?: string];

const CAMPUS_SEEDS: CampusSeed[] = [
  // 関西 (Kansai Featured + Top + Large)
  ['doshisha', 35.0298, 135.7608, '今出川駅', '/assets/universities/doshisha.svg'],
  ['kwangaku', 34.7697, 135.3447, '甲東園駅', '/assets/universities/kwangaku.svg'],
  ['kansai', 34.7738, 135.5105, '関大前駅', '/assets/universities/kansai.svg'],
  ['kyoto', 35.0262, 135.7808, '出町柳駅'],
  ['osaka', 34.8226, 135.5245, '阪大病院前駅'],
  ['kobe', 34.7258, 135.2353, '六甲駅'],
  ['kindai', 34.6512, 135.5882, '長瀬駅'],
  ['ryukoku', 34.9636, 135.7679, '龍谷大前深草駅'],
  ['kyotosangyo', 35.0695, 135.7563, '上賀茂神社前'],
  ['konan', 34.7294, 135.2683, '摂津本山駅'],

  // 関東 (Kanto Top + Large)
  ['utokyo', 35.7127, 139.762, '本郷三丁目駅'],
  ['isct', 35.6048, 139.6837, '大岡山駅'],
  ['hitotsubashi', 35.6939, 139.4426, '国立駅'],
  ['waseda', 35.709, 139.7195, '早稲田駅'],
  ['sophia', 35.6836, 139.7318, '四ツ谷駅'],
  ['tus', 35.6994, 139.7414, '飯田橋駅'],
  ['icu', 35.6865, 139.5301, '武蔵境駅'],
  ['meiji', 35.6974, 139.7615, '御茶ノ水駅'],
  ['aogaku', 35.6606, 139.7104, '表参道駅'],
  ['rikkyo', 35.7297, 139.7031, '池袋駅'],
  ['chuo', 35.6426, 139.4029, '中央大学・明星大学駅'],
  ['hosei', 35.696, 139.7415, '市ケ谷駅'],
  ['gakushuin', 35.7169, 139.7099, '目白駅'],
  ['nihon', 35.6968, 139.7623, '水道橋駅'],
  ['toyo', 35.7224, 139.7495, '白山駅'],
  ['komazawa', 35.6295, 139.6592, '駒沢大学駅'],
  ['senshu', 35.6973, 139.7547, '神保町駅'],
  ['teikyo', 35.6317, 139.4237, '高幡不動駅'],
  ['meijigakuin', 35.6368, 139.7318, '白金台駅'],
  ['seikei', 35.7145, 139.5736, '吉祥寺駅'],
  ['kokugakuin', 35.6548, 139.7097, '渋谷駅'],
  ['shibaura', 35.6606, 139.7948, '豊洲駅'],
  ['chibatech', 35.6897, 140.0209, '津田沼駅'],
  ['tsukuba', 36.1095, 140.1016, 'つくば駅'],
  ['chiba', 35.6272, 140.1035, '西千葉駅'],
  ['ynu', 35.4737, 139.5914, '羽沢横浜国大駅'],
  ['tmu', 35.6197, 139.3812, '南大沢駅'],
  ['tufs', 35.6736, 139.5194, '多磨駅'],
  ['ocha', 35.7183, 139.731, '茗荷谷駅'],

  // 北海道・東北
  ['hokudai', 43.0715, 141.3414, '札幌駅'],
  ['tohoku', 38.2546, 140.8406, '川内駅'],
  ['tohokugakuin', 38.2528, 140.8758, '五橋駅'],

  // 中部・北陸
  ['nagoya', 35.1544, 136.9665, '名古屋大学駅'],
  ['kanazawa', 36.5446, 136.7097, '金沢駅'],
  ['niigata', 37.8682, 138.9422, '新潟大学前駅'],
  ['shinshu', 36.2504, 137.9806, '松本駅'],
  ['meijo', 35.1342, 136.976, '塩釜口駅'],
  ['chukyo', 35.1381, 136.9652, '八事駅'],

  // 中国・四国
  ['hiroshima', 34.402, 132.7128, '西条駅'],
  ['okayama', 34.6873, 133.922, '法界院駅'],

  // 九州・沖縄
  ['kyushu', 33.596, 130.2192, '九大学研都市駅'],
  ['kumamoto', 32.8131, 130.7276, '黒髪町駅'],
  ['kagoshima', 31.5714, 130.5453, '唐湊駅'],
  ['fukuoka', 33.5486, 130.363, '福大前駅'],
];

const CAMPUS_BY_ID = new Map(CAMPUS_SEEDS.map((seed) => [seed[0], seed]));
const excludedIds = new Set(universityManifest.permanently_excluded_univs);

export const UNIVERSITIES: UniversityMaster[] = universityManifest.universities
  .filter((u) => !excludedIds.has(u.id) && !excludedIds.has(u.db_id))
  .map((u) => {
    const id = u.db_id;
    const campusSeed = CAMPUS_BY_ID.get(id);
    const campusNames = u.campus_names ?? [];
    const campuses = id === 'ritsumei'
      ? RITSUMEI_CAMPUSES
      : campusSeed
        ? [rectCampus(id + '-main', campusNames[0] ?? 'メイン', campusSeed[3], campusSeed[1], campusSeed[2])]
        : [];
    return {
      id,
      name: u.name,
      nameEn: u.name_en,
      nameKo: u.name_ko,
      shortName: u.short_name,
      domain: '@' + u.email_domain,
      mono: u.monogram,
      region: u.region as UniversityMaster['region'],
      tier: u.scale_tier as UniversityMaster['tier'],
      gpaScale: u.gpa_scale as UniversityMaster['gpaScale'],
      capLimit: UNIVERSITY_CAP_DEFAULTS[id] ?? 24,
      logoPath: LOGO_MANIFEST[id]?.path ?? (id === 'ritsumei' ? '/assets/universities/ritsumei.svg' : campusSeed?.[4]),
      campusRadiusMode: SUBURBAN_CAMPUS_IDS.has(id) ? 'suburban' : 'urban',
      syllabusUrl: u.url,
      campusNames,
      showCatalogFallback: u.requires_jp_ip || u.engine === 'pending_phase_3',
      campuses,
    };
  });

export const UNIVERSITY_BY_NAME: Record<string, UniversityMaster> = Object.fromEntries(
  UNIVERSITIES.map((u) => [u.name, u])
);
const UNIVERSITY_BY_ID = new Map(UNIVERSITIES.map((u) => [u.id, u]));

const ONBOARDING_FEATURED_IDS = [
  'utokyo', 'kyoto', 'osaka', 'tohoku', 'nagoya', 'kyushu', 'hokudai', 'isct', 'hitotsubashi', 'kobe',
  'tsukuba', 'chiba', 'ynu', 'hiroshima', 'tmu', 'okayama',
  'waseda', 'kanazawa', 'sophia', 'tus', 'icu',
  'meiji', 'aogaku', 'rikkyo', 'chuo', 'hosei',
  'doshisha', 'ritsumei', 'kwangaku', 'kansai',
];

export const ONBOARDING_FEATURED_UNIVERSITIES = ONBOARDING_FEATURED_IDS
  .map((id) => UNIVERSITY_BY_ID.get(id))
  .filter((university): university is UniversityMaster => university !== undefined);

export const FEATURED_UNIVERSITIES: UniversityMaster[] = [
  UNIVERSITY_BY_NAME['立命館大学'],
  UNIVERSITY_BY_NAME['同志社大学'],
  UNIVERSITY_BY_NAME['関西学院大学'],
  UNIVERSITY_BY_NAME['関西大学'],
];

export const UNIVERSITY_CATALOG_ID_ALIASES: Record<string, string> = {
  ...Object.fromEntries(
    universityManifest.universities.filter((u) => u.id !== u.db_id).map((u) => [u.id, u.db_id])
  ),
  tokyo: 'utokyo',
  todai: 'utokyo',
  kyodai: 'kyoto',
  handai: 'osaka',
  titech: 'isct',
};

export function getSupportedUniversity(nameOrId: string): UniversityMaster | undefined {
  const raw = nameOrId.trim();
  const id = raw.toLowerCase();
  return Object.hasOwn(UNIVERSITY_BY_NAME, raw)
    ? UNIVERSITY_BY_NAME[raw]
    : UNIVERSITY_BY_ID.get(UNIVERSITY_CATALOG_ID_ALIASES[id] ?? id);
}

export function normalizeUniversityCatalogId(nameOrId: string): string {
  return getSupportedUniversity(nameOrId)?.id ?? nameOrId.trim().toLowerCase();
}

export function getUniversityCatalogAliasIds(nameOrId: string): string[] {
  const university = getSupportedUniversity(nameOrId);
  if (!university) return [];
  return [
    university.id,
    ...Object.keys(UNIVERSITY_CATALOG_ID_ALIASES).filter((alias) => UNIVERSITY_CATALOG_ID_ALIASES[alias] === university.id),
  ];
}

export function getUniversityMeta(nameOrId: string): UniversityMaster {
  return getSupportedUniversity(nameOrId) ?? UNIVERSITY_BY_ID.get('ritsumei')!;
}

export function matchesUniversityEmail(email: string, university?: string): boolean {
  const match = /^[^\s@]+@([^\s@]+)$/i.exec(email.trim());
  if (!match) return false;
  const domain = '@' + match[1].toLowerCase();
  if (university !== undefined) return getSupportedUniversity(university)?.domain === domain;
  return UNIVERSITIES.some((u) => u.domain === domain);
}

const UNI_PREFECTURE_BY_ID: Record<string, string> = {
  // 関西
  osaka: '大阪府',
  kindai: '大阪府',
  kobe: '兵庫県',
  kwangaku: '兵庫県',
  konan: '兵庫県',
  // 関東
  ynu: '神奈川県',
  chibatech: '千葉県',
  chiba: '千葉県',
  tsukuba: '茨城県',
  // 北海道・東北
  hokudai: '北海道',
  tohoku: '宮城県',
  tohokugakuin: '宮城県',
  // 中部
  kanazawa: '石川県',
  niigata: '新潟県',
  shinshu: '長野県',
  // 中国・四国
  hiroshima: '広島県',
  okayama: '岡山県',
  // 九州・沖縄
  kumamoto: '熊本県',
  kagoshima: '鹿児島県',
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
  return UNIVERSITIES.filter((u) =>
    [u.id, u.name, u.nameEn, u.nameKo, u.shortName, u.domain, u.region, ...u.campusNames]
      .some((value) => value?.toLowerCase().includes(q))
  );
}

export function getOnboardingUniversities(query: string): UniversityMaster[] {
  return query.trim() ? searchUniversities(query) : ONBOARDING_FEATURED_UNIVERSITIES;
}
