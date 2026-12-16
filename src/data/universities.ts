

import universityManifest from '../../data/univ_v2_55_manifest.json' with { type: 'json' };
import universityCampusCatalog from './universityCampusCatalog.json' with { type: 'json' };
import type { CampusBoundaryDef, UniversityMaster } from '@/types/komanavi';

interface CampusSpec {
  code: string;
  name: string;
  station: string;
  nearbyStations: string[];
  railLines: string[];
  lat: number;
  lng: number;
  roadMain?: string;
  roadSub?: string;
  riverName?: string;
}

const UNIVERSITY_CAMPUS_SPECS = universityCampusCatalog as Record<string, CampusSpec[]>;

function buildRectCampusDef(spec: CampusSpec, halfLat = 0.0024, halfLng = 0.0032): CampusBoundaryDef {
  return {
    code: spec.code,
    name: spec.name,
    station: spec.station,
    nearbyStations: spec.nearbyStations,
    railLines: spec.railLines,
    roadMain: spec.roadMain ?? `${spec.name}メイン通り`,
    roadSub: spec.roadSub ?? `${spec.station}通り`,
    riverName: spec.riverName ?? 'キャンパス周辺',
    center: [spec.lat, spec.lng],
    boundary: [
      [spec.lat + halfLat, spec.lng - halfLng],
      [spec.lat + halfLat, spec.lng + halfLng * 0.88],
      [spec.lat - halfLat * 0.9, spec.lng + halfLng],
      [spec.lat - halfLat, spec.lng - halfLng * 0.92],
    ],
  };
}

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

const SIX_YEAR_FACULTY_RE = /(医学部|歯学部|松戸歯学部|薬学部|獣医学部|共同獣医学部|医学群|医薬保健学域)/;

/** Returns standard undergraduate duration (6 for medicine/dentistry/pharmacy/veterinary, 4 otherwise). */
export function getFacultyProgramYears(faculty?: string | null): 4 | 6 {
  const clean = (faculty ?? '').trim();
  if (!clean) return 4;
  return SIX_YEAR_FACULTY_RE.test(clean) ? 6 : 4;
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
  const normalizedYear = (year ?? '').trim().replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
  const isGraduate = /(?:院|修士|博士|M[12]|D[1-3])/i.test(normalizedYear);
  const gradeNum = parseStudentGradeNumber(year);
  const gradeLabel = isGraduate ? '大学院' : `${Math.min(6, Math.max(1, gradeNum))}年次`;

  if (isGraduate) {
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

export const RITSUMEI_CAMPUSES: CampusBoundaryDef[] = [
  {
    code: 'kinugasa',
    name: '衣笠',
    station: '北野白梅町駅',
    nearbyStations: UNIVERSITY_CAMPUS_SPECS.ritsumei[0].nearbyStations,
    railLines: UNIVERSITY_CAMPUS_SPECS.ritsumei[0].railLines,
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
    nearbyStations: UNIVERSITY_CAMPUS_SPECS.ritsumei[1].nearbyStations,
    railLines: UNIVERSITY_CAMPUS_SPECS.ritsumei[1].railLines,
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
    nearbyStations: UNIVERSITY_CAMPUS_SPECS.ritsumei[2].nearbyStations,
    railLines: UNIVERSITY_CAMPUS_SPECS.ritsumei[2].railLines,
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
  buildRectCampusDef(UNIVERSITY_CAMPUS_SPECS.ritsumei[3]),
];

const excludedIds = new Set(universityManifest.permanently_excluded_univs);

export const UNIVERSITIES: UniversityMaster[] = universityManifest.universities
  .filter((u) => !excludedIds.has(u.id) && !excludedIds.has(u.db_id))
  .map((u) => {
    const id = u.db_id;
    const specs = UNIVERSITY_CAMPUS_SPECS[id] ?? [];
    const campuses = id === 'ritsumei'
      ? RITSUMEI_CAMPUSES
      : specs.map((spec) => buildRectCampusDef(spec));
    const campusNames = u.campus_names && u.campus_names.length >= campuses.length
      ? u.campus_names
      : campuses.map((c) => c.name);
    return {
      id,
      name: u.name,
      nameEn: u.name_en,
      shortName: u.short_name,
      domain: '@' + u.email_domain,
      mono: u.monogram,
      region: u.region as UniversityMaster['region'],
      tier: u.scale_tier as UniversityMaster['tier'],
      gpaScale: u.gpa_scale as UniversityMaster['gpaScale'],
      capLimit: UNIVERSITY_CAP_DEFAULTS[id] ?? 24,
      logoPath: undefined,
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

export const UNIVERSITY_CATALOG_ID_ALIASES: Record<string, string> = {
  ...Object.fromEntries(
    universityManifest.universities.filter((u) => u.id !== u.db_id).map((u) => [u.id, u.db_id])
  ),
  aoyama: 'aogaku',
  kwansei: 'kwangaku',
  ritsumeikan: 'ritsumei',
  chibakoudai: 'chibatech',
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
  const aliases = new Set<string>([university.id]);
  for (const [alias, canonical] of Object.entries(UNIVERSITY_CATALOG_ID_ALIASES)) {
    if (canonical === university.id) aliases.add(alias);
    if (alias === university.id) aliases.add(canonical);
  }
  return Array.from(aliases);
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
    [u.id, u.name, u.nameEn, u.shortName, u.domain, u.region, ...u.campusNames]
      .some((value) => value?.toLowerCase().includes(q))
  );
}

export function getOnboardingUniversities(query: string): UniversityMaster[] {
  return query.trim() ? searchUniversities(query) : UNIVERSITIES;
}

const UNIVERSITY_SCHOOL_COLORS: Record<string, string> = {
  ritsumei: '#8B1D24',
  doshisha: '#5B2B82',
  kwangaku: '#3182F6',
  kansai: '#3182F6',
  kobe: '#7F1D1D',
  kindai: '#3182F6',
  ryukoku: '#991B1B',
  kyotosangyo: '#3182F6',
  konan: '#7C2D12',
  utokyo: '#3182F6',
  kyoto: '#3182F6',
  osaka: '#3182F6',
  isct: '#3182F6',
  hitotsubashi: '#881337',
  waseda: '#7A1C1C',
  keio: '#3182F6',
  meiji: '#4C1D95',
  aogaku: '#065F46',
  rikkyo: '#6D28D9',
  chuo: '#3182F6',
  hosei: '#C2410C',
  sophia: '#7F1D1D',
  tus: '#3182F6',
  icu: '#3182F6',
  gakushuin: '#334155',
  nihon: '#DC2626',
  toyo: '#3182F6',
  komazawa: '#6B21A8',
  senshu: '#065F46',
  tsukuba: '#5B21B6',
  chiba: '#9F1239',
  ynu: '#3182F6',
  tmu: '#3182F6',
  tufs: '#047857',
  ocha: '#BE185D',
  hokudai: '#14532D',
  tohoku: '#581C87',
  nagoya: '#064E3B',
  kanazawa: '#3182F6',
  niigata: '#3182F6',
  shinshu: '#15803D',
  meijo: '#B91C1C',
  chukyo: '#3182F6',
  hiroshima: '#047857',
  okayama: '#3182F6',
  kyushu: '#7F1D1D',
  kumamoto: '#991B1B',
  kagoshima: '#B45309',
  fukuoka: '#3182F6',
};

const FALLBACK_SCHOOL_COLORS = ['#3182F6', '#374151', '#0F766E', '#3182F6', '#9F1239', '#3182F6'] as const;

/** Returns the representative hex school color for a university (used for 6px dots and badges). */
export function getUniversitySchoolColor(nameOrId: string): string {
  const meta = getUniversityMeta(nameOrId);
  if (UNIVERSITY_SCHOOL_COLORS[meta.id]) return UNIVERSITY_SCHOOL_COLORS[meta.id];
  let hash = 0;
  for (let i = 0; i < meta.id.length; i += 1) {
    hash = (hash * 31 + meta.id.charCodeAt(i)) >>> 0;
  }
  return FALLBACK_SCHOOL_COLORS[hash % FALLBACK_SCHOOL_COLORS.length];
}

export const ADMISSION_YEAR_OPTIONS = [2026, 2025, 2024, 2023, 2022, 2021, 2020] as const;

/** Returns current Japanese academic year (April start). */
export function getCurrentJapaneseAcademicYear(refDate: Date = new Date()): number {
  const year = refDate.getFullYear();
  const month = refDate.getMonth() + 1;
  return month >= 4 ? year : year - 1;
}

/** Converts admission year (e.g. 2026) into region- and program-matched grade label (`1回生`/`1年生`..`6回生`/`6年生`/`院生`). */
export function deriveGradeFromAdmissionYear(
  admissionYear: number,
  uniName: string,
  refDate: Date = new Date(),
  faculty?: string | null
): string {
  const currentAcadYear = getCurrentJapaneseAcademicYear(refDate);
  const nthYear = Math.max(1, currentAcadYear - admissionYear + 1);
  const meta = getUniversityMeta(uniName);
  const suffix = meta.region === '関西' ? '回生' : '年生';
  const maxUndergraduateYears = getFacultyProgramYears(faculty);
  if (nthYear <= maxUndergraduateYears) return `${nthYear}${suffix}`;
  return '院生';
}
