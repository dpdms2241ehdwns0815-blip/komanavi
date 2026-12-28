import { getCampusConvenienceSource } from '@/data/campusConvenienceSources';
import {
  getCachedUniversityVisualShard,
  loadUniversityVisualShard,
  type UniversityVisualRecord,
} from '@/data/guideVisuals';
import {
  getUniversityMeta,
  UNIVERSITY_CAP_DEFAULTS,
} from '@/data/universities';
import { getFacultiesForUniversity } from '@/data/universityFaculties';
import universityGuideVisualsRaw from '@/data/universityGuideVisuals.json';
import {
  attachGuideMetadata,
  getOfficialPostBadgeLabel,
  isHotPinnedActive,
  isOfficialGuidePostId,
  isOfficialProtectedPost,
  MIN_HOT_REQUIRED_LIKES,
  OFFICIAL_GUIDE_ID_PREFIX,
} from '@/lib/campusGuideLogic';
import {
  CAMPUS_LIFE_IMAGES,
  GUIDE_PHOTOS,
  resolveUniversityPhotos,
} from '@/lib/guide/guideMediaAssets';
import {
  buildCampusLifeGuideRich,
  buildHousingGuideRich,
  buildHowtoGuideRich,
  buildRishuTextbookGuideRich,
  buildSchoolIntroGuideRich,
  GUIDE_LAST_VERIFIED_AT,
  type GuideTemplateContext,
} from '@/lib/guide/guideTemplates';
import {
  UNIVERSITY_SYMBOL_PROFILES,
  type UniversityHistoricEmblem,
  type UniversitySymbolProfile,
} from '@/lib/guide/universitySymbolProfiles';
import type {
  OfficialBadgeLabel,
  PostGuideCta,
  PostItem,
  UniversityName,
} from '@/types/komanavi';

export {
  CAMPUS_LIFE_IMAGES,
  getOfficialPostBadgeLabel,
  GUIDE_LAST_VERIFIED_AT,
  GUIDE_PHOTOS,
  isHotPinnedActive,
  isOfficialGuidePostId,
  isOfficialProtectedPost,
  loadUniversityVisualShard,
  OFFICIAL_GUIDE_ID_PREFIX,
  UNIVERSITY_SYMBOL_PROFILES,
  type UniversityHistoricEmblem,
  type UniversitySymbolProfile,
};

const UNIVERSITY_VISUALS = universityGuideVisualsRaw as Record<string, UniversityVisualRecord>;

function resolveRegionGradeWord(region: string): string {
  return region === '関西' ? '1回生' : '1年生';
}

export function getDefaultOfficialGuideCtas(uniName: string): PostGuideCta[] {
  return [
    {
      id: 'cta_course_search',
      label: '時間割・授業を検索',
      kind: 'course_search',
      primary: true,
    },
    {
      id: 'cta_compose_freshman',
      label: '新入生板に投稿する',
      kind: 'compose_board',
      targetBoard: '新入生板',
    },
    {
      id: 'cta_open_any',
      label: `${getUniversityMeta(uniName).shortName}の何でも板を見る`,
      kind: 'open_board',
      targetBoard: '何でも板',
    },
  ];
}

export interface OfficialGuideTemplateDraft {
  id: 'school_intro' | 'campus_life' | 'freshman_thread';
  label: string;
  boardName: string;
  officialBadge: OfficialBadgeLabel;
  title: string;
  body: string;
}

export function buildOfficialGuideTemplatesForUniversity(
  uniOrId: string,
  assignedCampus?: string
): OfficialGuideTemplateDraft[] {
  const meta = getUniversityMeta(uniOrId);
  const faculties = getFacultiesForUniversity(meta.id);
  const convenience = getCampusConvenienceSource(meta.id);
  const capDefault = UNIVERSITY_CAP_DEFAULTS[meta.id] ?? 24;
  const visual = getCachedUniversityVisualShard(meta.id) ?? UNIVERSITY_VISUALS[meta.id];
  const symbolProfile = UNIVERSITY_SYMBOL_PROFILES[meta.id];
  const gradeWord = resolveRegionGradeWord(meta.region);

  const campusLines = meta.campuses.slice(0, 6).map((campus) => {
    const stations = (campus.nearbyStations ?? []).slice(0, 2).join(' / ') || campus.station;
    const lines = (campus.railLines ?? []).slice(0, 2).join('・');
    const highlight = assignedCampus && campus.name === assignedCampus ? '（現在選択中）' : '';
    return `・${campus.name}キャンパス${highlight}：最寄 ${stations}${lines ? `（${lines}）` : ''}`;
  });

  const introBody = [
    visual?.summary ||
      `${meta.name}（${meta.region}エリア）のキャンパス・アクセス・学部構成・履修上限（CAP）をまとめた完全ガイドです。`,
    '',
    ...(symbolProfile
      ? [
          '【大学の象徴・雰囲気】',
          `象徴スポット：${symbolProfile.symbolLandmark}`,
          `建学の精神・理念：${symbolProfile.motto}`,
          symbolProfile.campusVibe,
          '',
        ]
      : []),
    '【主なキャンパス・最寄駅】',
    ...campusLines,
    '',
    `【学部・学域（全${faculties.length}学部）】`,
    faculties.join(' / '),
    '',
    `【履修上限（CAP）の目安：半期 ${capDefault}単位前後】`,
    `${gradeWord}は必修と語学を先に固定し、テスト科目とレポート科目を分散させながら時間割を組むのがおすすめです。`,
  ].join('\n');

  const campusLifeBody = [
    `${meta.name}での毎日の通学・学食・連絡バス・学年暦・公式ポータルをまとめた保存版ガイドです。`,
    '',
    `・学食：${convenience.cafeteriaLabel}（${convenience.cafeteriaUrl}）`,
    `・バス・アクセス：${convenience.shuttleLabel}（${convenience.shuttleUrl}）`,
    `・学年暦・学事予定：${convenience.calendarUrl}`,
    `・大学公式サイト：${convenience.officialRootUrl}`,
    ...(convenience.libraryUrl ? [`・図書館案内：${convenience.libraryUrl}`] : []),
  ].join('\n');

  const freshmanThreadBody = [
    `${meta.name}の新入生・在学生のみなさん、ようこそ コマナビ へ！`,
    '',
    '履修登録の疑問、空きコマのおすすめスポット、サークル・バイト・通学の相談など、気になることを気軽にコメントしてみてください。',
    '',
    `※ 通常の投稿は共感（いいね）${MIN_HOT_REQUIRED_LIKES}件以上で HOT 掲示板に掲載されます。役に立った情報には共感を押して応援できます。`,
  ].join('\n');

  return [
    {
      id: 'school_intro',
      label: '学校紹介テンプレ',
      boardName: '新入生板',
      officialBadge: '学校紹介',
      title: `【2026年度版】${meta.name} 完全ガイド｜キャンパス・アクセス・象徴から学生生活まで総まとめ`,
      body: introBody,
    },
    {
      id: 'campus_life',
      label: '学食・バスガイドテンプレ',
      boardName: '何でも板',
      officialBadge: '公式ガイド',
      title: `【毎日使える保存版】${meta.name}の学食・バス・図書館＆公式ポータル総まとめ`,
      body: campusLifeBody,
    },
    {
      id: 'freshman_thread',
      label: '新入生質問スレテンプレ',
      boardName: '新入生板',
      officialBadge: '公式ガイド',
      title: `【質問＆自己紹介】${meta.shortName} 新入生・在学生ウェルカムスレッド`,
      body: freshmanThreadBody,
    },
  ];
}

function buildFallbackSymbolProfile(metaName: string, region: string): UniversitySymbolProfile {
  return {
    symbolLandmark: `${metaName}の主要キャンパス`,
    motto: `${region}を拠点とした学びと探究`,
    campusVibe: `${metaName}のキャンパス動線と学部構成は公式案内で最新情報を参照できます。`,
    studentTip: '1限前の到着時間と昼休みの食堂ピークを初週に実測しておくと毎日の移動が安定します。',
  };
}

export function buildUniversityStarterGuidePosts(
  uniName: UniversityName,
  assignedCampus?: string,
  visualOverride?: UniversityVisualRecord
): PostItem[] {
  const meta = getUniversityMeta(uniName);
  const faculties = getFacultiesForUniversity(meta.id);
  const convenience = getCampusConvenienceSource(meta.id);
  const capDefault = UNIVERSITY_CAP_DEFAULTS[meta.id] ?? 24;
  const visual = visualOverride ?? getCachedUniversityVisualShard(meta.id) ?? UNIVERSITY_VISUALS[meta.id];
  const symbolProfile = UNIVERSITY_SYMBOL_PROFILES[meta.id] ?? buildFallbackSymbolProfile(meta.name, meta.region);
  const primaryCampus = meta.campuses.find((campus) => campus.name === assignedCampus) ?? meta.campuses[0];
  const campusNamesList = meta.campuses.map((campus) => campus.name).join('・');
  const photos = resolveUniversityPhotos(visual, meta.name);

  const ctx: GuideTemplateContext = {
    meta,
    assignedCampus,
    faculties,
    convenience,
    capDefault,
    visual,
    symbolProfile,
    primaryCampus,
    campusNamesList,
    photos,
    officialSite: {
      label: `${meta.name}の公式サイト`,
      description: '在学生向けの案内、所属学部の窓口、学生支援のページを探す',
      url: convenience.officialRootUrl,
    },
    academicCalendar: {
      label: '学年暦・学事日程',
      description: '自分の学部・課程の授業日、補講日、試験期間を確認する',
      url: convenience.calendarUrl,
    },
    accessLink: {
      label: convenience.shuttleLabel,
      description: convenience.shuttleSummary,
      url: convenience.shuttleUrl,
    },
    gradeWord: resolveRegionGradeWord(meta.region),
  };

  const introRich = attachGuideMetadata(buildSchoolIntroGuideRich(ctx), GUIDE_LAST_VERIFIED_AT.school_intro);
  const rishuRich = attachGuideMetadata(buildRishuTextbookGuideRich(ctx), GUIDE_LAST_VERIFIED_AT.rishu_textbook);
  const lifeRich = attachGuideMetadata(buildCampusLifeGuideRich(ctx), GUIDE_LAST_VERIFIED_AT.campus_life);
  const howtoRich = attachGuideMetadata(buildHowtoGuideRich(ctx), GUIDE_LAST_VERIFIED_AT.howto);
  const housingRich = attachGuideMetadata(buildHousingGuideRich(ctx), GUIDE_LAST_VERIFIED_AT.housing);

  return [
    {
      id: `${OFFICIAL_GUIDE_ID_PREFIX}${meta.id}_school_intro`,
      board: '新入生板',
      author: 'コマナビ',
      isOfficial: true,
      officialBadge: '学校紹介',
      isAutoGuide: true,
      anon: false,
      isMine: false,
      time: '公式ガイド',
      createdMinutesAgo: 1,
      title: `${meta.name}の入学準備とキャンパス案内`,
      body: introRich.subtitle,
      likes: 0,
      liked: false,
      views: 0,
      reports: 0,
      reportedByMe: false,
      blinded: false,
      hidden: false,
      comments: [],
      commentCount: 0,
      guideRich: introRich,
      guideCtas: [
        { id: 'intro_course_search', label: '時間割・授業を検索', kind: 'course_search', primary: true },
        { id: 'intro_compose_freshman', label: '新入生板に最初の投稿を書く', kind: 'compose_board', targetBoard: '新入生板' },
      ],
    },
    {
      id: `${OFFICIAL_GUIDE_ID_PREFIX}${meta.id}_rishu_textbook`,
      board: '履修・過去問',
      author: 'コマナビ',
      isOfficial: true,
      officialBadge: '公式ガイド',
      isAutoGuide: true,
      anon: false,
      isMine: false,
      time: '公式ガイド',
      createdMinutesAgo: 2,
      title: 'はじめての履修登録と時間割の組み方',
      body: rishuRich.subtitle,
      likes: 0,
      liked: false,
      views: 0,
      reports: 0,
      reportedByMe: false,
      blinded: false,
      hidden: false,
      comments: [],
      commentCount: 0,
      guideRich: rishuRich,
      guideCtas: [
        { id: 'rishu_course_search', label: '時間割・授業を検索', kind: 'course_search', primary: true },
        { id: 'rishu_open_board', label: '履修・過去問板を見る', kind: 'open_board', targetBoard: '履修・過去問' },
        { id: 'rishu_compose_freshman', label: '新入生板で履修を質問する', kind: 'compose_board', targetBoard: '新入生板' },
      ],
    },
    {
      id: `${OFFICIAL_GUIDE_ID_PREFIX}${meta.id}_campus_life`,
      board: '何でも板',
      author: 'コマナビ',
      isOfficial: true,
      officialBadge: '公式ガイド',
      isAutoGuide: true,
      anon: false,
      isMine: false,
      time: '公式ガイド',
      createdMinutesAgo: 3,
      title: `${meta.shortName}の学食・通学・図書館ガイド`,
      body: lifeRich.subtitle,
      likes: 0,
      liked: false,
      views: 0,
      reports: 0,
      reportedByMe: false,
      blinded: false,
      hidden: false,
      comments: [],
      commentCount: 0,
      guideRich: lifeRich,
      guideCtas: [
        { id: 'life_compose_freshman', label: '新入生板で質問する', kind: 'compose_board', targetBoard: '新入生板', primary: true },
        { id: 'life_open_any', label: '何でも板を見る', kind: 'open_board', targetBoard: '何でも板' },
        { id: 'life_cafeteria_url', label: '学食案内を開く', kind: 'external_url', url: convenience.cafeteriaUrl },
        { id: 'life_official_url', label: '大学公式サイト', kind: 'external_url', url: convenience.officialRootUrl },
      ],
    },
    {
      id: `${OFFICIAL_GUIDE_ID_PREFIX}${meta.id}_howto`,
      board: '新入生板',
      author: 'コマナビ',
      isOfficial: true,
      officialBadge: '公式ガイド',
      isAutoGuide: true,
      anon: false,
      isMine: false,
      time: '公式ガイド',
      createdMinutesAgo: 4,
      title: 'コマナビで時間割を作り、掲示板を使う',
      body: howtoRich.subtitle,
      likes: 0,
      liked: false,
      views: 0,
      reports: 0,
      reportedByMe: false,
      blinded: false,
      hidden: false,
      comments: [],
      commentCount: 0,
      guideRich: howtoRich,
      guideCtas: [
        { id: 'howto_course_search', label: '時間割・授業を検索', kind: 'course_search', primary: true },
        { id: 'howto_compose_freshman', label: '新入生板に最初の投稿を書く', kind: 'compose_board', targetBoard: '新入生板' },
        { id: 'howto_open_any', label: '何でも板を見る', kind: 'open_board', targetBoard: '何でも板' },
      ],
    },
    {
      id: `${OFFICIAL_GUIDE_ID_PREFIX}${meta.id}_housing`,
      board: '何でも板',
      author: 'コマナビ',
      isOfficial: true,
      officialBadge: '公式ガイド',
      isAutoGuide: true,
      anon: false,
      isMine: false,
      time: '公式ガイド',
      createdMinutesAgo: 5,
      title: 'はじめての一人暮らし・学生寮｜住まい選びから退去まで',
      body: housingRich.subtitle,
      likes: 0,
      liked: false,
      views: 0,
      reports: 0,
      reportedByMe: false,
      blinded: false,
      hidden: false,
      comments: [],
      commentCount: 0,
      guideRich: housingRich,
      guideCtas: [
        { id: 'housing_compose', label: '何でも板で住まいについて質問する', kind: 'compose_board', targetBoard: '何でも板', primary: true },
      ],
    },
  ];
}

export async function buildUniversityStarterGuidePostsAsync(
  uniName: UniversityName,
  assignedCampus?: string
): Promise<PostItem[]> {
  const meta = getUniversityMeta(uniName);
  const shard = await loadUniversityVisualShard(meta.id);
  return buildUniversityStarterGuidePosts(uniName, assignedCampus, shard);
}
