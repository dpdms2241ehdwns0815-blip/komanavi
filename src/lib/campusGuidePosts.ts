import { getCampusConvenienceSource } from '@/data/campusConvenienceSources';
import {
  getUniversityMeta,
  UNIVERSITY_CAP_DEFAULTS,
} from '@/data/universities';
import { getFacultiesForUniversity } from '@/data/universityFaculties';
import universityGuideVisualsRaw from '@/data/universityGuideVisuals.json';
import {
  getOfficialPostBadgeLabel,
  isHotPinnedActive,
  isOfficialGuidePostId,
  isOfficialProtectedPost,
  MIN_HOT_REQUIRED_LIKES,
  OFFICIAL_GUIDE_ID_PREFIX,
} from '@/lib/campusGuideLogic';
import type {
  OfficialBadgeLabel,
  PostGuideCta,
  PostGuideImageAsset,
  PostGuideRichContent,
  PostItem,
  UniversityName,
} from '@/types/komanavi';

export {
  getOfficialPostBadgeLabel,
  isHotPinnedActive,
  isOfficialGuidePostId,
  isOfficialProtectedPost,
  OFFICIAL_GUIDE_ID_PREFIX,
};

interface UniversityVisualRecord {
  id: string;
  name: string;
  summary?: string;
  heroImage?: PostGuideImageAsset | null;
  photos?: Array<PostGuideImageAsset & { useInGuide?: boolean }>;
}

const UNIVERSITY_VISUALS = universityGuideVisualsRaw as Record<string, UniversityVisualRecord>;

const CAMPUS_LIFE_IMAGES = {
  courses: {
    url: '/assets/guides/course-planning-students.webp',
    width: 960,
    height: 640,
    alt: '窓際の机で時間割を見ながら履修について話し合う二人の学生',
    credit: 'コマナビ',
  },
  lunch: {
    url: '/assets/guides/cafeteria-lunch-students.webp',
    width: 960,
    height: 640,
    alt: '学生食堂で定食を前に、笑顔で話しながら昼食をとる二人の学生',
    credit: 'コマナビ',
  },
  community: {
    url: '/assets/guides/student-library-portrait.webp',
    thumbUrl: '/assets/guides/student-library-portrait-thumb.webp',
    width: 960,
    height: 640,
    alt: '図書館の窓際で、スマートフォンを手に微笑む学生',
  },
} satisfies Record<string, PostGuideImageAsset>;

function stockPhoto(id: number, slug: string, credit: string, alt: string, height = 533): PostGuideImageAsset {
  return {
    url: `https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?auto=compress&cs=tinysrgb&w=800`,
    width: 800,
    height,
    alt,
    credit: `${credit} / Pexels`,
    sourceUrl: `https://www.pexels.com/photo/${slug}-${id}/`,
  };
}

const GUIDE_PHOTOS = {
  courses: stockPhoto(5537531, 'crop-black-woman-writing-on-paper-near-unrecognizable-ethnic-girlfriend', 'Zen Chung', '資料を広げてノートを取る二人の学生の手元'),
  cafeteria: stockPhoto(6880541, 'close-up-of-a-meal', 'minchephoto photography', 'お盆に並ぶご飯、みそ汁、おかず'),
  community: stockPhoto(9430888, 'crop-unrecognizable-black-woman-writing-in-notebook-and-using-smartphone', 'Monstera Production', 'スマートフォンを手に、ノートに書き込む人の手元'),
  housing: stockPhoto(6348095, 'crop-unrecognizable-woman-sealing-carton-parcel-with-tape', 'Liza Summer', '引っ越し用の段ボール箱をテープで閉じる手元'),
  housingViewing: {
    url: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/f/f0/Empty_Tokyo_apartment_with_tatami_2.jpg/960px-Empty_Tokyo_apartment_with_tatami_2.jpg',
    width: 960,
    height: 720,
    alt: '引き戸の向こうに四畳半の和室が見える、東京都内の集合住宅の室内',
    credit: 'Douglas P. Perkins · CC BY-SA 3.0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Empty_Tokyo_apartment_with_tatami_2.jpg',
  },
};

const RITSUMEIKAN_HISTORIC_EMBLEM: PostGuideImageAsset = {
  url: 'https://upload.wikimedia.org/wikipedia/commons/9/90/Ritsumeikan_logo.gif',
  width: 85,
  height: 130,
  fit: 'contain',
  alt: '立命館大学の校章',
  caption: '「立命」の文字を図案化した立命館大学の校章（歴史資料）',
  credit: 'Wikimedia Commons · Public domain',
  sourceUrl: 'https://commons.wikimedia.org/wiki/File:Ritsumeikan_logo.gif',
};

const RITSUMEIKAN_KINUGASA_EAST_GATE: PostGuideImageAsset = {
  url: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/af/East_Gate_of_Kinugasa_Campus_%28Ritsumeikan_University%2C_Kyoto%2C_Japan%29.JPG/960px-East_Gate_of_Kinugasa_Campus_%28Ritsumeikan_University%2C_Kyoto%2C_Japan%29.JPG',
  width: 960,
  height: 684,
  alt: '立命館大学衣笠キャンパスの東門と以学館（2008年撮影）',
  credit: 'RoyHalzenski · Public domain',
  sourceUrl: 'https://commons.wikimedia.org/wiki/File:East_Gate_of_Kinugasa_Campus_(Ritsumeikan_University,_Kyoto,_Japan).JPG',
};

interface UniversitySymbolProfile {
  symbolLandmark: string;
  motto?: string;
  campusVibe: string;
  studentTip: string;
}

const UNIVERSITY_SYMBOL_PROFILES: Record<string, UniversitySymbolProfile> = {
  utokyo: {
    symbolLandmark: '安田講堂・赤門・本郷銀杏並木',
    motto: '進取の精神',
    campusVibe:
      '1・2年次は駒場キャンパスで幅広い教養課程を学び、進学選択を経て本郷・柏などの専門課程へ進む独自のシステムが特徴です。',
    studentTip:
      '駒場時代の履修選択と評定（基本平均点）が進学選択に直結するため、早い段階から自分の興味と得点バランスを意識しておくと安心です。',
  },
  kyoto: {
    symbolLandmark: '百周年時計台記念館・クスノキ',
    motto: '自由の学風',
    campusVibe:
      '吉田キャンパスを中心に学生の自主性を重んじる自由な研究文化が根付いており、鴨川や出町柳、百万遍周辺が学生生活の舞台になります。',
    studentTip:
      '一般教養（全学共通科目）の選択肢が非常に豊富なので、シラバスと先輩の口コミを見ながら興味のあるゼミ・講義を早めに見つけるのがコツです。',
  },
  osaka: {
    symbolLandmark: '銀杏並木・待兼山・各キャンパスの研究棟',
    motto: '地域に生き世界に伸びる',
    campusVibe:
      '豊中・吹田・箕面の3キャンパスを学内連絡バスが結んでおり、文理を横断した総合研究大学ならではのスケール感があります。',
    studentTip:
      '1年次の共通教育は豊中キャンパスが中心ですが、学年が上がると吹田・箕面へ移動する学部も多いため、連絡バスのダイヤ把握が毎日の余裕につながります。',
  },
  ritsumei: {
    symbolLandmark: '衣笠 存心館・BKC セントラルサーカス・OIC フューチャープラザ',
    motto: '自由と清新',
    campusVibe:
      '京都（衣笠）、滋賀（びわこ・くさつ）、大阪（いばらき）の3大拠点に多彩な学部が展開され、生協食堂やシャトルバス網が非常に充実しています。',
    studentTip:
      'キャンパスごとに最寄駅やバスの混み具合が大きく異なります。特にBKC（南草津駅）や衣笠（バス通学）は2限・3限前の移動時間に余裕を持っておくのが鉄則です。',
  },
  doshisha: {
    symbolLandmark: 'クラーク記念館・彰栄館・赤レンガ建築群',
    motto: '良心を手腕に運用する人物の養成',
    campusVibe:
      '京都御所の北側に位置する今出川キャンパスと、自然豊かな京田辺キャンパスの2拠点体制。重要文化財の赤レンガ校舎群が象徴です。',
    studentTip:
      '今出川は地下鉄今出川駅直結でアクセス抜群、京田辺は広大な敷地と最新施設が魅力です。キャンパス間移動がある日は移動時間を必ず時間割上で確保しましょう。',
  },
  kwangaku: {
    symbolLandmark: '時計台（旧図書館）・中央芝生・スパニッシュミッション建築',
    motto: 'Mastery for Service（奉仕のための練達）',
    campusVibe:
      '西宮上ケ原の赤瓦とクリーム色の校舎、そして中央芝生の景色は関西屈指の美しさ。神戸三田・西宮聖和とあわせて落ち着いた学びの環境が広がります。',
    studentTip:
      '上ケ原は阪急甲東園・仁川からの坂道やバス利用が定番ルートです。雨の日の通学ルートと空きコマの図書館・カフェ拠点を早めに決めておくと快適です。',
  },
  kansai: {
    symbolLandmark: '千里山 簡文館・凛風館・関大前通り',
    motto: '学の実化',
    campusVibe:
      '阪急関大前駅から続く活気ある学生街「関大前通り」と、緑の多い広大な千里山キャンパスが一体となった賑やかな雰囲気が魅力です。',
    studentTip:
      '千里山キャンパスは敷地が広く、学部棟間の移動に10分近くかかることもあります。連続した時限は教室の場所をマップで確認しながら組むのがおすすめです。',
  },
  waseda: {
    symbolLandmark: '大隈記念講堂・大隈重信像・戸山キャンパス',
    motto: '学問の独立',
    campusVibe:
      '高田馬場〜早稲田エリアに広がる学生街と「ワセメシ」文化、そして日本最大級のサークル数と国際色豊かな交流が日常に溢れています。',
    studentTip:
      '早稲田・戸山・西早稲田と複数キャンパスにまたがって授業を取る学生も多く、科目登録の抽選結果に応じた第2・第3候補を用意しておくのが定番の進め方です。',
  },
  meiji: {
    symbolLandmark: '駿河台 リバティタワー・和泉ラーニングスクエア',
    motto: '権利自由・独立自治',
    campusVibe:
      '御茶ノ水（駿河台）、明大前（和泉）、中野、生田と都心アクセス抜群の都市型キャンパスを展開。就活やインターンとの両立もしやすい環境です。',
    studentTip:
      '文系学部は1・2年次が和泉、3・4年次が駿河台と拠点が切り替わります。和泉図書館やリバティタワーの展望食堂など、学年ごとの定番スポットを楽しめます。',
  },
  aogaku: {
    symbolLandmark: '青山キャンパス ガウチャー記念礼拝堂・イチョウ並木',
    motto: '地の塩、世の光',
    campusVibe:
      '渋谷・表参道から徒歩圏内の青山キャンパスと、広々とした研究・スポーツ環境を備えた相模原キャンパスの2拠点で学べます。',
    studentTip:
      '青山キャンパス周辺はランチやカフェの選択肢が豊富ですが、昼休みは学食も含めて大変混み合います。2限空きや少し早めの昼食シフトを上手に使う学生が多いです。',
  },
  rikkyo: {
    symbolLandmark: '池袋 本館（モリス館）・ツタの絡まる赤レンガ校舎',
    motto: 'Pro Deo et Patria（神と国のために）',
    campusVibe:
      '池袋駅西口からすぐの立地に、ツタの絡まる赤レンガ校舎とチャペルが並ぶ落ち着いた空間。新座キャンパスとあわせてリベラルアーツ教育に定評があります。',
    studentTip:
      '全学共通カリキュラムの英語や教養科目が充実しています。春学期の最初に図書館（池袋図書館）の予約席・グループ学習室の使い方を覚えておくと重宝します。',
  },
  chuo: {
    symbolLandmark: '多摩キャンパス ヒルトップ・茗荷谷キャンパス',
    motto: '實地應用ノ素ヲ養フ',
    campusVibe:
      '多摩モノレール直結で広大な学びの空間が広がる多摩キャンパスと、都心に位置する茗荷谷（法学部）・後楽園（理工学部）が連携しています。',
    studentTip:
      '多摩キャンパスは学食棟「ヒルトップ」のメニュー数が圧巻です。移動距離がある分、通学定期の区間や空きコマの過ごし方を早めに定着させると楽になります。',
  },
  hosei: {
    symbolLandmark: '市ケ谷 ボアソナード・タワー・外濠校舎',
    motto: '自由と進歩',
    campusVibe:
      '外濠の桜並木を見下ろす市ケ谷キャンパスを象徴に、多摩・小金井の3キャンパスで多彩な学部が活動しています。',
    studentTip:
      '市ケ谷は複数路線（JR・東京メトロ・都営線）が使えて都内移動が便利です。ボアソナード・タワーのエレベーター混雑を見込んで少し早めに教室へ向かうのがコツです。',
  },
  sophia: {
    symbolLandmark: '四谷 1号館・クルトゥルハイム聖堂・メインストリート',
    motto: '他者のために、他者とともに',
    campusVibe:
      '四谷駅から徒歩数分の単一主要キャンパスに全学部が集結しており、留学生との交流や語学・国際系科目の多さが大きな特徴です。',
    studentTip:
      '全学部が同じキャンパスにいるため、他学部の授業（全学共通科目）も移動負担なく履修しやすいのが強みです。メインストリート周辺の交流も活発です。',
  },
  hokudai: {
    symbolLandmark: 'クラーク博士胸像・ポプラ並木・イチョウ並木・古河記念講堂',
    motto: 'Boys, be ambitious（フロンティア精神）',
    campusVibe:
      '札幌駅北口から広がる圧倒的スケールの緑豊かなキャンパス。四季ごとの風景が美しく、学内移動は自転車が定番スタイルです。',
    studentTip:
      'キャンパスが南北に非常に長いため、連続した時限で北側の学部棟と南側の教養棟を行き来しないよう、教室の位置関係を確認しながら時間割を組むのが重要です。',
  },
  tohoku: {
    symbolLandmark: '片平・川内・青葉山キャンパス（地下鉄東西線直結）',
    motto: '研究第一・門戸開放・実学尊重',
    campusVibe:
      '仙台市地下鉄東西線で川内・青葉山などの主要キャンパスが直結しており、高い研究水準と「学都仙台」の暮らしやすさが両立しています。',
    studentTip:
      '1・2年次は川内キャンパスでの全学教育科目が中心です。青葉山へ移動する理系学生は地下鉄の所要時間と発車間隔を把握しておくと移動がスムーズです。',
  },
  nagoya: {
    symbolLandmark: '豊田講堂・東山キャンパス',
    motto: '勇気ある知識人',
    campusVibe:
      '地下鉄名城線「名古屋大学駅」直結の開放的な東山キャンパスが中心。文理の距離が近く、穏やかで研究に集中しやすい雰囲気が魅力です。',
    studentTip:
      'キャンパス中央のグリーンベルト周辺に図書館や食堂が集まっています。南部食堂・北部食堂など複数ある学食を使い分けると混雑を避けられます。',
  },
  kobe: {
    symbolLandmark: '六甲台本館・眺望テラスからの神戸港ビュー',
    motto: '真摯・自由・協同',
    campusVibe:
      '六甲山の麓に広がるキャンパスは、神戸の街と海を一望できる絶景と「神大の坂」が名物。落ち着いた学風と学生同士の距離の近さが魅力です。',
    studentTip:
      '阪急六甲・JR六甲道からの市バス（36系統など）は朝と昼に非常に混みます。1限がある日は1〜2本前のバスに乗る習慣をつけると遅刻を防げます。',
  },
  kyushu: {
    symbolLandmark: '伊都キャンパス 椎木講堂・センターゾーン',
    motto: '自律的に改革を続け、国際的に最高水準の研究教育を展開',
    campusVibe:
      '日本最大級の敷地面積を誇る伊都キャンパスを中心に、最新の研究設備と開放的な自然環境の中で学べるのが大きな特徴です。',
    studentTip:
      '九大学研都市駅からの昭和バスが通学の生命線です。悪天候や試験日はバス待ち列が長くなるため、時刻表と混雑時間帯を早めに体感しておくと安心です。',
  },
  kindai: {
    symbolLandmark: '東大阪キャンパス ACADEMIC THEATER（アカデミックシアター）',
    motto: '実学教育と人格の陶冶',
    campusVibe:
      'マンガと専門書が融合したアカデミックシアターや24時間使える自習室など、学生目線の最新施設とエネルギッシュな校風が魅力です。',
    studentTip:
      '近鉄長瀬駅からの「まなびや通り」は飲食店も豊富です。人気施設や自習ブースは試験前にすぐ埋まるため、普段から空きコマの作業場所を2〜3ヶ所確保しておきましょう。',
  },
  tsukuba: {
    symbolLandmark: '松美池・ペデストリアンデッキ（ループ道路）',
    motto: '開かれた大学',
    campusVibe:
      '学群・学類制という柔軟な学びの仕組みと、南北に広がるキャンパスを結ぶ自転車＆循環バス文化が筑波ならではの個性です。',
    studentTip:
      '学生宿舎や周辺アパートからの自転車通学が基本です。第1〜第3エリア間の移動距離があるため、連続時限のエリア配置をシラバスで必ず確認して組みましょう。',
  },
  hitotsubashi: {
    symbolLandmark: '国立キャンパス 兼松講堂・時計台棟・大学通りの桜並木',
    motto: 'Captains of Industry',
    campusVibe:
      '国立駅から続く大学通りの並木道とロマネスク様式の兼松講堂が象徴。1年次からの少人数ゼミ教育と社会科学分野の深い議論に定評があります。',
    studentTip:
      '少人数ゼミの発表準備や文献読み込みが大学生活の中心になります。附属図書館の資料検索とグループ学習室を早いうちから活用するのがおすすめです。',
  },
  isct: {
    symbolLandmark: '大岡山 本館・桜並木・湯島キャンパス',
    motto: '科学の進歩と人々の幸せを探求',
    campusVibe:
      '旧東京工業大学と旧東京医科歯科大学が統合した理工・医歯学の総合研究大学。春の大岡山キャンパス桜並木は地域でも有名な名所です。',
    studentTip:
      'クォーター制や専門実験・演習のスケジュール管理が重要になります。課題締切と出席要件を時間割アプリにまとめておくと学期後半の負担がぐっと減ります。',
  },
};

function getUniversityPhotos(uniId: string, uniName: string): PostGuideImageAsset[] {
  const rec = UNIVERSITY_VISUALS[uniId];
  if (!rec) return [];
  const approvedPhotos = [rec.heroImage, ...(rec.photos?.filter((photo) => photo.useInGuide) ?? [])];
  const uniquePhotos = new Map<string, PostGuideImageAsset>();
  for (const photo of approvedPhotos) {
    if (photo?.url && !uniquePhotos.has(photo.url)) uniquePhotos.set(photo.url, photo);
  }
  return [...uniquePhotos.values()].map((photo, idx) => {
    const commonsFile = photo.url.match(/\/wikipedia\/commons\/(?:thumb\/)?[a-f0-9]\/[a-f0-9]{2}\/([^/?]+)/i)?.[1];
    return {
      url: photo.url,
      thumbUrl: photo.thumbUrl || photo.url,
      width: photo.width || 960,
      height: photo.height || 640,
      alt: photo.alt || `${uniName} キャンパス風景 ${idx + 1}`,
      credit: photo.credit || 'Wikimedia Commons',
      sourceUrl: photo.sourceUrl ?? (commonsFile ? `https://commons.wikimedia.org/wiki/File:${commonsFile}` : undefined),
    };
  });
}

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
  const visual = UNIVERSITY_VISUALS[meta.id];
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
          `【大学の象徴・雰囲気】`,
          `象徴スポット：${symbolProfile.symbolLandmark}`,
          ...(symbolProfile.motto ? [`建学の精神・理念：${symbolProfile.motto}`] : []),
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
    `※ 通常の投稿は共感（いいね）${MIN_HOT_REQUIRED_LIKES}件以上で HOT 掲示板に掲載されます。役に立った情報にはぜひ共感を押して応援しましょう。`,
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

export function buildUniversityStarterGuidePosts(
  uniName: UniversityName,
  assignedCampus?: string
): PostItem[] {
  const meta = getUniversityMeta(uniName);
  const faculties = getFacultiesForUniversity(meta.id);
  const convenience = getCampusConvenienceSource(meta.id);
  const visual = UNIVERSITY_VISUALS[meta.id];
  const photos = getUniversityPhotos(meta.id, meta.name);
  const symbolProfile = UNIVERSITY_SYMBOL_PROFILES[meta.id];
  const primaryCampus = meta.campuses.find((campus) => campus.name === assignedCampus) ?? meta.campuses[0];
  const campusNamesList = meta.campuses.map((campus) => campus.name).join('・');
  const [p0, p1, p2, p3, p4] = photos;
  const isRitsumeikan = meta.id === 'ritsumei';
  const historicEmblem = isRitsumeikan ? RITSUMEIKAN_HISTORIC_EMBLEM : undefined;
  const campusRoutePhoto = isRitsumeikan ? RITSUMEIKAN_KINUGASA_EAST_GATE : p1;
  const campusOrientationPhoto = isRitsumeikan ? p1 : p3;

  const universityGuide = {
    universityName: meta.name,
    universityShortName: meta.shortName,
  };
  const officialSite = {
    label: `${meta.name}の公式サイト`,
    description: '在学生向けの案内、所属学部の窓口、学生支援のページを探す',
    url: convenience.officialRootUrl,
  };
  const academicCalendar = {
    label: '学年暦・学事日程',
    description: '自分の学部・課程の授業日、補講日、試験期間を確認する',
    url: convenience.calendarUrl,
  };
  const accessLink = {
    label: convenience.shuttleLabel,
    description: convenience.shuttleSummary,
    url: convenience.shuttleUrl,
  };

  const introRich: PostGuideRichContent = {
    ...universityGuide,
    heroImage: p0,
    categoryLabel: '入学準備・大学案内',
    subtitle: `${meta.name}で迎える新学期。自分が通うキャンパスを確認し、当日の持ち物、教室までの経路、最初の2週間の手続きを整理しましょう。`,
    pointBox: {
      title: '入学前にそろえる3つの情報',
      items: [
        '所属学部が指定するガイダンスの日時・会場・持ち物',
        '自宅から教室の入口までの経路と、遅れたときの予備ルート',
        '大学アカウントの初期設定期限と履修登録の日程',
      ],
    },
    sections: [
      {
        id: 'about_university',
        heading: `${meta.name}の基本情報`,
        photo: historicEmblem,
        paragraphs: [
          visual?.summary ?? `${meta.name}は${meta.region}に拠点を置く大学です。所属学部や学年によって通うキャンパスが変わる場合があります。`,
          ...(symbolProfile ? [`${symbolProfile.symbolLandmark}は、${meta.shortName}を知る手がかりになる場所のひとつです。${symbolProfile.campusVibe}`] : []),
          '大学サイトの全学向け案内を読んだら、所属学部・学科のページに進みましょう。ガイダンスが複数ある場合は、自分の学年・入学区分・会場が合っているかを個別に確認します。',
        ],
        summaryTable: [
          { label: '大学名', value: `${meta.name}（${meta.shortName}）` },
          { label: '主なキャンパス', value: campusNamesList },
          ...(primaryCampus ? [{ label: assignedCampus === primaryCampus.name ? '選択中のキャンパス' : '代表キャンパス', value: `${primaryCampus.name}・最寄り ${primaryCampus.station}` }] : []),
          ...(symbolProfile?.motto ? [{ label: '理念・標語', value: symbolProfile.motto }] : []),
        ],
        links: [
          officialSite,
          ...(historicEmblem ? [{
            label: '校章の由来',
            description: '立命館大学の校章に込められた文字と、その成り立ちを読む',
            url: 'https://www.ritsumei.ac.jp/profile/info/emblem/',
          }] : []),
        ],
      },
      {
        id: 'campuses_detail',
        heading: 'キャンパス別の駅と通学ルート',
        paragraphs: [
          '案内に大学名しか書かれていなければ、建物名をキャンパスマップで探します。同じ学部でも、式典・語学・体育・サークル活動の会場は普段と違うことがあります。',
          '経路検索では、到着地点に授業を受ける建物を入れましょう。駅のホームからバス停までの徒歩、降車後の坂道、建物内で教室を探す時間も見込んでおきます。',
        ],
        highlights: ['建物名をキャンパスマップで探します', '授業を受ける建物'],
        photo: campusRoutePhoto,
        subsections: meta.campuses.map((campus, idx) => {
          const stations = (campus.nearbyStations ?? []).join('、') || campus.station;
          const lines = (campus.railLines ?? []).join('、');
          return {
            id: `campus_${idx}`,
            heading: `${campus.name}キャンパス${assignedCampus === campus.name ? '（選択中）' : ''}`,
            paragraphs: [
              `最寄り駅・停留所の候補は${stations}です。${lines ? `路線の目安は${lines}です。` : ''}出入口やバスの乗り場は公式のアクセス案内で確認してください。`,
            ],
          };
        }),
        callout: {
          tone: 'tip',
          title: '通学メモの記入例',
          body: '月曜1限　9:00開始\n教室前に着く時刻　8:45\n正門から教室まで　徒歩8分\n\n乗り換えを1本逃したときの便と、雨の日に使う入口も書いておきます。',
        },
        links: [accessLink],
      },
      {
        id: 'faculties_overview',
        heading: '所属学部の案内で確認すること',
        paragraphs: [
          '所属名がわかったら、入学年度に対応する履修要項を保存します。同じ科目名でも、学科・クラスにより曜日や担当教員が異なる場合があります。履修や授業に関する質問は教務窓口、学生証や生活上の相談は学生支援窓口から担当を探します。',
          '下の一覧はアプリで参照できる学部・学域です。学科名や改組前後の名称は、入学書類に印字された正式名称と照らし合わせてください。',
        ],
        chips: faculties,
        bullets: [
          { title: '出席するガイダンス', detail: '学部説明、語学のクラス分け、健康診断など、予約・提出が必要なものからカレンダーへ入れます。' },
          { title: 'アクセスするシステム', detail: '学内ポータル、大学メール、授業支援システムをそれぞれ開き、スマホと普段使う端末からログインできるか試します。' },
          { title: '提出物と初回授業', detail: '必要書類の提出先、学生証を受け取る場所、教科書購入の案内を保存します。初回授業の教室変更も確認します。' },
        ],
      },
      {
        id: 'first_two_weeks',
        heading: '入学前から授業開始2週目まで',
        photo: campusOrientationPhoto,
        timelineSteps: [
          { step: '1', title: '入学前｜案内と締切を保存する', detail: 'ガイダンス資料を端末に保存し、日時・会場・持ち物を予定に入れます。すぐに通信できないときも見られるよう、地図の入口と建物名を控えます。' },
          { step: '2', title: '初登校｜よく使う建物を歩いてみる', detail: '教室と教室の間、学食、図書館、学生窓口への動線を歩きます。学生証や学内Wi-Fiに問題がある場合は、対応窓口と受付時間も控えます。' },
          { step: '3', title: '授業の初週｜授業の変更と登録状況を照合', detail: '教員の案内で課題、教科書、欠席時の連絡方法を確認。抽選結果や登録漏れがないか大学のポータルで見直します。' },
          { step: '4', title: '2週目｜移動と生活の予定を調整', detail: '連続授業に間に合うか、食事時間が取れるかを実測し、必要に応じて大学指定の修正期間内に履修を調整します。慣れるまでは予定を詰めすぎず調整できる時間を残します。' },
        ],
        checklist: {
          title: '初登校前に確認',
          items: ['会場のキャンパス名・建物名・集合時刻を確認した', '必要な書類や身分証を用意した', '大学メールと学内ポータルにログインできる', '登録締切と担当窓口の受付時間を控えた'],
        },
        links: [academicCalendar],
      },
      {
        id: 'campus_contacts',
        heading: '困ったときに連絡する窓口',
        paragraphs: [
          '連絡先を探すときは、まず所属学部名で検索します。大学代表の窓口にたどり着いた場合は、所属と手続きの名前を伝えて担当を確認しましょう。キャンパスごとに窓口の場所や受付時間が異なることもあります。',
          '問い合わせには、予定や書類の正式名称、案内の発行日、今の状況を添えます。締切が迫っている場合は、その日時も先に伝えましょう。',
          '学籍番号などを求められたら、大学指定の窓口やフォームを使います。',
        ],
        summaryTable: [
          { label: '履修・授業・成績', value: '所属学部の教務。科目名、科目コード、学期と、どの手続きで止まっているかを伝える' },
          { label: '学生証・奨学金', value: '学生支援の窓口。申請書類、対象要件、提出方法と受付時間を確認する' },
          { label: '大学メール・Wi-Fi', value: '情報システムの窓口。使った端末、ログイン先、表示されたエラーを伝える' },
          { label: '健康や授業上の配慮', value: '保健・学生相談・修学支援の窓口。予約方法と、授業担当者への連絡方法を相談する' },
        ],
        callout: {
          tone: 'tip',
          title: 'ガイダンス会場の問い合わせ例',
          body: '件名　4月○日の新入生ガイダンス会場について\n\n○○学部に入学予定です。入学案内では○○棟、学部サイトでは△△棟と記載されています。\n○月○日○時のガイダンスの集合場所を教えていただけますか。',
        },
        links: [officialSite],
      },
    ],
    faqs: [
      { q: '入学書類と地図でキャンパス名が違います。', a: '建物名、所在地、案内の発行日を照合しましょう。判断できなければ、該当する案内名と学部・学年を添えて、ガイダンス担当窓口に確認します。' },
      { q: '教科書は入学前に買ったほうがいいですか？', a: '事前購入が明記されている科目から用意します。指定が曖昧なら初回の案内で版・ISBN・オンライン教材コードの有無を確認してから買うと、買い直しを防げます。' },
      { q: '通学定期はどの路線で買えばいいですか？', a: '普段通うキャンパスが決まったら、大学の通学証明の扱いと交通事業者の指定経路を確認します。経路を比較するときは、運賃に加えて乗り換え、雨の日の徒歩、帰宅時の便数も確認してください。' },
    ],
  };

  const rishuRich: PostGuideRichContent = {
    ...universityGuide,
    heroImage: GUIDE_PHOTOS.courses,
    categoryLabel: '履修登録・時間割',
    subtitle: '必修から時間割を組み、抽選に外れたときの候補を残す。単位の数え方から、履修登録後に確認する画面までまとめました。',
    pointBox: {
      title: '最初に開くページ',
      items: ['入学年度に対応する履修要項・卒業要件表', '時間割・シラバスと、所属学部の登録スケジュール', '大学の履修登録システムと、登録結果の照会画面'],
    },
    sections: [
      {
        id: 'cap_basics',
        heading: '卒業要件と登録上限を先に確認する',
        paragraphs: [
          '履修要項の卒業要件表を手元に置きます。「必修」「選択必修」「専門」「共通・教養」などの欄に、必要数・修得済み・今学期の予定を並べると、不足している区分が見えます。',
          'CAPは登録できる単位の上限です。学期・年度のどちらで計算するか、集中講義や再履修を含むかは所属学部のルールを確認しましょう。配当年次、先に修得すべき科目、進級に必要な科目にも印をつけます。',
        ],
        highlights: ['CAP', '配当年次'],
        summaryTable: [
          { label: '必修・選択必修', value: '科目コード、指定クラス、開講学期、未修得時に次に取れる時期を控える' },
          { label: '区分別の単位', value: '区分ごとに「必要数 − 修得済み数」を計算し、今学期に埋める欄を決める' },
          { label: 'CAP・履修条件', value: '所属学部の上限、対象外科目、学年・クラス・前提科目を確認する' },
          { label: '締切の種類', value: '先行登録、抽選結果発表、通常登録、修正・取消、最終確認を別々に記録する' },
        ],
        callout: {
          tone: 'info',
          title: '単位を数えるときの例',
          body: '専門の選択必修　12単位必要\n修得済み　4単位\n今学期の履修候補　4単位\n\n候補をすべて修得すると、残りは4単位です。登録中や結果待ちの科目は、修得済みと分けて記録します。',
        },
      },
      {
        id: 'five_steps',
        heading: '続けられる時間割を組む5ステップ',
        photo: CAMPUS_LIFE_IMAGES.courses,
        subsections: [
          { id: 'step_required', heading: '1. 必修・指定クラスを先に置く', paragraphs: ['指定された科目・クラスと自動登録の有無を確認します。似た科目名は科目コードでも照合し、語学・実験・実習のように連続時限を使う科目はまとめて確保します。'] },
          { id: 'step_rhythm', heading: '2. 教室間の移動と生活時間を測る', paragraphs: ['登校時刻から逆算して起床・出発時刻を決めます。昼休みをまたぐ授業がある日は食事時間を、別キャンパスへ移動する日は乗り場までの徒歩と待ち時間を確保します。'] },
          {
            id: 'step_eval',
            heading: '3. 試験・レポート・予習の負荷を分散する',
            paragraphs: [
              'シラバスで評価配分、出席条件、授業外学習、グループ課題の有無を見ます。',
              '中間試験、期末試験、課題の締切をカレンダーに置いてみましょう。期末試験が少なくても、毎週の課題が同じ時期に重なることがあります。',
            ],
          },
          { id: 'step_syllabus', heading: '4. 登録条件と受講方法を確認する', paragraphs: ['対面、同時配信、オンデマンドを区別します。オンデマンド科目も視聴・課題の期限を時間割に置きます。定員、先着・抽選、他学部履修の可否は、シラバスと専用の登録案内を照合します。'] },
          { id: 'step_backup', heading: '5. 抽選に備えて同じ区分の候補を用意する', paragraphs: ['本命科目が外れたときに必要な単位区分を埋められる科目を2つ控えます。候補ごとに科目コード、曜日時限、申込期限をメモします。コマナビの時間割は、別案の比較や毎日の確認に活用できます。'] },
        ],
      },
      {
        id: 'rishu_checklist',
        heading: '大学のポータルで申請・確定する',
        paragraphs: [
          '下書きができたら、大学が指定する履修システムで手続きします。授業支援システムのコース参加や、コマナビへの時間割登録のほかに、大学側の履修登録の状態を確認してください。',
          '申請したら、登録内容の控えを保存します。結果公開日に再度ログインし、確定した科目と抽選待ちやエラーの科目を照合します。画面の表示名は大学によって異なります。',
          '登録結果がガイダンスの指示と食い違う場合は、修正期限までに教務へ連絡しましょう。',
        ],
        highlights: ['結果公開日', '修正期限まで'],
        checklist: {
          title: '登録結果の照合',
          items: ['必修の科目コードとクラスが指示どおり', '区分別の単位数、重複、所属学部のCAPを確認', '抽選の当落を確認し、必要なら代替科目を申請', '登録エラーが解消し、必要科目の確定を確認', '履修の修正・取消期限と、手続後の結果確認日を記録'],
        },
        callout: {
          tone: 'tip',
          title: '教務への問い合わせ例',
          body: '○○学部1年です。前期の科目［コード］を申請しましたが、履修結果に未登録と表示されています。\n\n［日時］に申請した際の画面が手元にあります。修正期間中の手続きと提出先を教えていただけますか。',
        },
        links: [academicCalendar, officialSite],
      },
      {
        id: 'rishu_recovery',
        heading: '登録後に予定が変わったとき',
        paragraphs: [
          '時間割が確定したら、各科目の初回案内から、初回課題の締切、欠席時の連絡方法、教室変更を見る場所を拾います。課題を出したら大学の授業ページで提出状況を確認し、教科書は指定された版や付属コードの有無を見てから購入します。',
          '履修を外したいときは、修正・取消期間と手続き方法を確認します。取消した科目が必修や前提科目だった場合、次に取れるのが翌学期か翌年度かも確認します。進級や資格取得に関わる場合は、申請前に所属の教務へ相談してください。',
        ],
        bullets: [
          { title: '同じ時限に授業が重なった', detail: '代わりのクラスの対象学年、空席、申請期限を確認し、変更できたら登録結果と授業ページの両方を確認する。' },
          { title: '定員や条件で登録できない', detail: 'エラーの文面を控え、所属・科目コード・登録日時を添えて教務に連絡する。抽選科目は代替案の締切も確認する。' },
          { title: '登録結果とアプリの時間割が違う', detail: '差のある科目だけを照合し、大学側で確定した科目や時限を反映する。前後の教室への移動も再確認する。' },
        ],
      },
    ],
    faqs: [
      { q: '抽選に落ちた科目へ出席すれば単位が取れますか？', a: '追加募集や再登録の案内を確認し、登録が確定するまで別案も残します。教室での参加だけで正式な履修が成立するかは、所属窓口の指示を確認してください。' },
      { q: 'GPAを試算するときは何を用意しますか？', a: '科目ごとの単位数、評価区分ごとのポイント、不可・取消・認定科目が計算対象かどうかを履修要項で確認します。コマナビの試算と大学が発行する成績表は、用途に応じて使い分けてください。' },
      { q: '初回の授業が登録結果の公開より早いときは？', a: 'シラバスや担当教員の案内で、登録予定者や抽選待ちの学生がどこで初回を受講するかを確認します。配布資料や初回課題を受け取る方法も聞いておきましょう。' },
    ],
  };

  const lifeRich: PostGuideRichContent = {
    ...universityGuide,
    heroImage: GUIDE_PHOTOS.cafeteria,
    categoryLabel: '学食・通学・図書館',
    subtitle: `${meta.name}の学食の営業時間、バスの運行、図書館の開館日。よく使う案内を、必要になる場面ごとにまとめました。`,
    pointBox: {
      title: '普段から控えておくと助かるもの',
      items: ['普段使う食堂の営業時間と、閉店時の食事場所', 'キャンパスまでの第一経路・予備経路・帰りの最終便', '所属キャンパスの図書館カレンダーと、授業変更の確認先'],
    },
    sections: [
      {
        id: 'cafeteria_guide',
        heading: '昼休みを使い切らない学食の選び方',
        photo: CAMPUS_LIFE_IMAGES.lunch,
        paragraphs: [
          '最初に店舗と営業日を確認します。食堂がいくつかあるなら、講義が早く終わる曜日に寄って、食堂から次の教室まで何分かかるか見ておきましょう。',
          '授業の合間が短い日は、売店や持参した食事も候補に。食べられる場所や決済方法を確認し、アレルギー表示で分からない点は店舗に尋ねます。',
        ],
        checklist: {
          title: '食堂へ向かう前の確認',
          items: ['利用する店舗と営業日が合っている', '授業期間と休業期間の営業時間を確認した', '次の教室までの移動時間を見込んだ', '利用できる決済手段や、売り切れ時の代わりを確認した'],
        },
        links: [{ label: convenience.cafeteriaLabel, description: '利用する店舗の営業案内やメニューを探す', url: convenience.cafeteriaUrl }],
      },
      {
        id: 'transit_shuttle',
        heading: '電車・バスが遅れたときの動き方',
        paragraphs: [
          '普段の所要時間に加えて、乗り換えに失敗したときの経路を出発前に控えます。連絡バスは乗り場が方向ごとに異なることもあるため、停留所名と地図上の位置をセットで保存します。',
          '運行に乱れが出た日は、交通事業者の案内と授業側の連絡を確認します。通常の授業と試験では、遅刻や受験の扱いが違う場合があります。',
        ],
        timelineSteps: [
          { step: '1', title: '運休区間・代替経路を調べる', detail: '公式の運行情報で、影響区間と再開見込みを確認します。バス時刻表の平日・土休日や、授業期間限定の便にも注意します。' },
          { step: '2', title: '大学の連絡を確認し、必要なら早めに連絡', detail: 'ポータルや授業ページで当日の扱いを確認し、所定の連絡先へ授業名・到着見込み・現在の状況を簡潔に伝えます。' },
          { step: '3', title: '必要な記録を残す', detail: '交通事業者の遅延証明書など指定された資料を保存します。提出先、提出期限、補講・追試の案内まで確認します。' },
        ],
        links: [accessLink],
      },
      {
        id: 'calendar_library',
        heading: '学年暦と図書館を課題の計画に使う',
        paragraphs: [
          '学年暦は所属学部・課程と対象年度を確認して保存します。祝日授業、曜日振替、補講、試験日程は別々に記録しましょう。試験期間だけ先にわかった場合は、個別試験の日時が発表されたら上書きします。',
          '図書館を使う前に、入館・貸出・自習席の利用条件を確認します。必要な本は、蔵書検索で所蔵館・配架場所・請求記号・利用可否を控えておくと探しやすくなります。',
          '別キャンパスにある本は、取り寄せの可否と受取館を確認します。',
        ],
        callout: {
          tone: 'tip',
          title: 'レポート前の空きコマを使う例',
          body: '最初の30分　書誌情報と請求記号を控える\n残りの時間　目次と課題に関係する章を確認する\n\n電子資料を学外で読むなら、大学の認証方法と利用条件も調べておきます。',
        },
        links: [
          academicCalendar,
          ...(convenience.libraryUrl ? [{ label: `${meta.name}の図書館案内`, description: '開館日、蔵書検索、学外利用の方法を確認する', url: convenience.libraryUrl }] : []),
          officialSite,
        ],
      },
      {
        id: 'free_period',
        heading: '空きコマに使う場所を2か所持っておく',
        photo: p2,
        paragraphs: [
          '次の授業まであまり時間がない日は、教室から近い席を第一候補にします。資料を読む日は図書館、オンライン授業の日は通話が許可される場所、グループ課題の日は予約できる部屋というように、用途で選びましょう。',
          '初めて行く場所では、電源やWi-Fiのほか、途中退席・飲食・通話のルールを確認します。試験前に満席だったときに備えて、次の教室に近い場所をもう一つ控えておくと移動が少なく済みます。',
        ],
        summaryTable: [
          { label: '短い空き時間', value: '次の教室から近い席でメール返信、課題提出、資料のダウンロードまで終わらせる' },
          { label: '長めの空きコマ', value: '図書館や学習スペースで資料を読む。次の授業への移動時間を引いて、切り上げる時刻を決める' },
          { label: 'オンライン授業', value: '通話の可否、Wi-Fi、電源を確認する。イヤホンに加え充電手段を用意する' },
          { label: 'グループ課題', value: '席の予約条件、ホワイトボードやモニターの利用可否を確認する' },
        ],
      },
    ],
    faqs: [
      { q: 'コマナビのお知らせと大学の案内が食い違います。', a: '案内の更新日と対象キャンパス・授業を確認し、手続きは大学の最新案内に従います。営業や運行は店舗・交通事業者の最新情報も確認してください。' },
      { q: '雨の日にバスで遅れそうなとき、何を伝えますか？', a: '授業名と時限、遅延している区間、到着見込みを伝えます。授業で連絡手段が指定されている場合はその方法を使い、試験時は教員に加えて教務窓口の案内を優先してください。' },
      { q: 'キャンパスの便利な場所を投稿してもいいですか？', a: 'キャンパス名、利用した曜日・時間帯、学生証や予約の要否を書くと参考になります。写真の背景に人の顔や学生証の番号が写っていないか確認してから投稿しましょう。' },
    ],
  };

  const howtoRich: PostGuideRichContent = {
    ...universityGuide,
    heroImage: CAMPUS_LIFE_IMAGES.community,
    categoryLabel: 'コマナビの使い方',
    subtitle: '授業を時間割に追加し、相談先の掲示板を見つける。初めて質問を投稿するときに使える文例も載せています。',
    pointBox: {
      title: '今日やってみること',
      items: ['今学期の授業を時間割に1コマ入れる', 'よく見る掲示板と通学に使う情報を見つける', '学部・学年・キャンパスなど、質問に必要な条件を整理する'],
    },
    sections: [
      {
        id: 'setup_steps',
        heading: '最初に使う機能を設定する',
        timelineSteps: [
          { step: '1', title: '所属大学とキャンパスを確認', detail: 'ホームやマップで表示されるキャンパスが自分の通学先になっているか確認します。複数キャンパスの授業を取るときは、場所を毎回シラバスで確認しましょう。' },
          { step: '2', title: '時間割に授業を追加', detail: '授業検索では授業名に加えて、曜日・時限や担当教員で絞ります。該当する科目を時間割に入れ、大学ポータルの確定結果と照らし合わせます。' },
          { step: '3', title: 'ホームのお知らせと掲示板を開く', detail: 'よく使う学食・バス・路線を確認し、フォローできる項目は登録します。続けて、履修・過去問板や新入生板で自分の疑問に近い投稿を探します。' },
        ],
      },
      {
        id: 'board_and_hot',
        heading: '相談内容に合った掲示板を選ぶ',
        photo: GUIDE_PHOTOS.community,
        paragraphs: [
          `「話題」には、同じ大学の投稿から反応が集まったものが載ります。通常投稿は共感${MIN_HOT_REQUIRED_LIKES}件以上が条件のひとつで、集まった反応などをもとに掲載対象が決まります。`,
          '投稿するときは、大学・学部、時限、利用したキャンパスなど、回答に必要な範囲で状況を添えます。タイトルに困りごとを一つ書き、本文に「確認したこと」と「知りたいこと」を分けると答えやすくなります。',
        ],
        summaryTable: [
          { label: '新入生板', value: '履修の始め方、ガイダンス、通学ルート\n例「正門から○○棟まで、歩いて何分ですか？」' },
          { label: '履修・過去問', value: '時間割、評価方法、授業の進み方\n例「火曜2限の〇〇は、毎週どのくらい予習が必要ですか？」' },
          { label: '何でも板', value: '学食、空きコマ、住まい、日常の情報交換\n例「夕方も使える自習場所はありますか？」' },
        ],
        callout: {
          tone: 'tip',
          title: 'そのまま使える質問の書き方',
          body: '［キャンパス・学部］の［学年］です。\n［公式案内やシラバス］で［確認した内容］までは分かりました。\n\n［知りたいこと1点］について、最近利用した方に教えていただけるとうれしいです。',
        },
      },
      {
        id: 'safety_manners',
        heading: '投稿する前に確認すること',
        paragraphs: [
          '匿名を選んだ投稿でも、文章や添付画像に書いた情報はほかの人に見えます。自分や他人の学籍番号、本名、連絡先、住所が掲載されていないか確認します。履修画面を添付する場合は、氏名欄や通知にも注意してください。',
          '授業資料や試験問題の共有は、教員や権利者の指示を確かめます。資料そのものを貼る代わりに、授業準備で役立った範囲や、自分が試した学習方法を自分の言葉で書くこともできます。',
        ],
        checklist: {
          title: '投稿直前のチェック',
          items: ['タイトルから質問の対象が分かる', '添付する画像から個人情報・不要な画面を除いた', '伝聞と自分が見たことを区別した', '回答をもらったら結果やお礼を返信できる'],
        },
        callout: {
          tone: 'info',
          title: '表示や投稿で困ったとき',
          body: '通常の投稿に問題がある場合は、投稿メニューから通報・ブロックの項目を確認できます。ガイドの表示を外す場合は、メニューの非表示を使います。投稿や返信で認証の案内が出た場合は、画面の指示に従ってください。',
        },
      },
      {
        id: 'board_examples',
        heading: '投稿例｜答えに必要な状況を添える',
        subsections: [
          { id: 'example_class', heading: '履修・過去問板で授業について聞く', paragraphs: ['「春学期の火曜2限、〇〇を履修予定です。シラバスでは毎回の課題と期末レポートで評価されると読みました。課題の量を見積もりたいので、最近受講した方が普段どのくらい予習したか教えてください。」', '担当教員や開講方法が変わっていると、前年度の経験はそのまま当てはまらないこともあります。回答を読んだら、その年度と自分のシラバスを照合します。'] },
          { id: 'example_campus', heading: '何でも板で学食や自習場所を紹介する', paragraphs: ['「○○キャンパスの△△へ、木曜の13時ごろに行きました。当日は席が空いていて、支払いには交通系ICが使えました。2限直後の混み方や土曜の営業は未確認です。」', '利用した日時と店名があれば、後から読む人も参考にできます。営業日や価格がわかる公式の案内があればリンクを添えます。'] },
        ],
      },
    ],
    faqs: [
      { q: '非表示にした公式ガイドを戻せますか？', a: 'HOT掲示板の下部に「非表示にした投稿を戻す」ためのボタンが表示されます。押すと自分が非表示にした投稿を再表示できます。' },
      { q: '時間割に登録した授業が変更になりました。', a: '変更の確定は大学ポータルや教員の案内を確認します。その後、コマナビの時間割に授業名・時限・教室の変更を反映してください。' },
      { q: '科目や教室の情報が見つかりません。', a: '科目名の一部、担当教員、曜限を組み合わせて探します。見つからない場合は大学のシラバスで正式名称と教室を確認し、登録済みの科目は大学の履修結果から照合しましょう。' },
    ],
  };

  const housingRich: PostGuideRichContent = {
    ...universityGuide,
    heroImage: p4 || p2 || p0,
    categoryLabel: '住まい・学生寮・引っ越し',
    subtitle: `${meta.shortName}への通学を想定した学生寮・賃貸の比較から、初期費用の見積もり、入居時の記録、退去時の精算確認まで。新生活の住まい選びに役立つ手順です。`,
    pointBox: {
      title: '住まい探し・内見の前に決めておくこと',
      items: [
        '家賃・寮費・光熱費・食費・通学費を合わせた毎月の上限',
        '授業を受けるキャンパスと、教室までの通学時間',
        '学生寮の募集締切と、賃貸の申込・契約・鍵の受取日',
      ],
    },
    sections: [
      {
        id: 'housing_budget',
        heading: '通学ルートと年間費用',
        paragraphs: [
          `まず所属学部の通学先を確認します。${primaryCampus ? `${primaryCampus.name}キャンパスなら、${primaryCampus.station}を起点に朝の乗り換えと夜の帰り道を調べます。` : '通学ルートは朝の時間帯と帰宅時の両方で調べます。'}`,
          '進級や授業で通学先が変わる予定があれば、住み替え時期と解約条件も見ておきます。',
          '学生寮・提携学生会館・民間賃貸は、月額だけでなく初期費用・食事・光熱費・家具家電の購入費を含めて年額で比べるのが基本です。',
        ],
        summaryTable: [
          { label: '入居時の支払い', value: '敷金、礼金、仲介手数料、保証料、保険、鍵交換、前家賃（寮は入寮費・保証金・布団リース等）' },
          { label: '毎月の支払い', value: '家賃・寮費、共益費、月額保証料、通信、光熱費、食費、通学費' },
          { label: '来年度も住む場合', value: '更新料・事務手数料、保険や保証契約の更新費（寮は在寮期間の延長可否）' },
          { label: '住み替える場合', value: '解約・退寮予告の期限、短期解約時の費用、退去時の清掃費、引っ越し費用' },
        ],
        callout: {
          tone: 'tip',
          title: '2件の見積もりを比べる例',
          body: '物件A　年97.6万円\n月6.8万円 × 12か月 ＋ 初期費用16万円\n\n物件B　年99.6万円\n月6.3万円 × 12か月 ＋ 初期費用24万円\n\n前家賃を月額に含めた場合は、初期費用に重ねて計上しません。敷金や寮の保証金は、必要な現金と最終的な負担額を区別して記録しましょう。',
        },
        links: [officialSite],
      },
      {
        id: 'housing_dormitory',
        heading: '学生寮・提携寮の選び方と注意点',
        paragraphs: [
          `${meta.name}の学生寮（大学直営寮・国際寮）や大学提携の学生会館は、民間賃貸より初期費用を抑えやすく、家具・家電や食事が付く物件も多いのが特徴です。一方で、定員や募集期間が限られ、書類選考・抽選になる場合があります。`,
          '合格発表の前後で募集要項が公開され、出願期間が短いことも少なくありません。寮を第一希望にする場合でも、選外になったときに備えて民間賃貸や生協・提携不動産の候補を並行して控えておくと安心です。',
        ],
        highlights: ['大学直営寮・国際寮', '募集期間', '選外になったときに備えて'],
        summaryTable: [
          { label: '大学直営寮・学生宿舎', value: '寮費が抑えやすく学内・近隣に多い。家計基準・通学距離・抽選などの入居資格と在寮期間（1〜2年など）を確認する' },
          { label: '国際寮・混住型レジデンス', value: '留学生と共用キッチン・ラウンジで交流できる。個室かユニット型か、語学要件や寮イベントへの参加ルールを確認する' },
          { label: '大学提携寮・学生会館', value: '家具・家電・Wi-Fi付きや朝夕の食事付きプランがあり引っ越し負担が少ない。食費込みの総額と門限・外泊届の有無を確認する' },
          { label: '民間賃貸（アパート等）', value: '間取りや生活リズムの自由度が高い。初期費用・更新料・家具家電の購入費まで含めて年額で比べる' },
        ],
        subsections: [
          {
            id: 'dorm_rules',
            heading: '募集要項と寮則で必ず見る項目',
            paragraphs: ['寮ごとに設備・費用の含まれ方・生活ルールが大きく異なります。出願前に最新の募集要項で次の3点を確認しましょう。'],
            bullets: [
              { title: '費用に含まれる範囲', detail: '月額寮費に水道・光熱費、インターネット、食費が含まれるか。入寮費・保証金・寝具リース代などの初期費用と返還条件も確認する。' },
              { title: '部屋タイプと共用設備', detail: '完全個室かシェアルームか、トイレ・シャワー・洗濯機が室内か共用か。自炊用キッチンの広さや冷蔵庫の持ち込み可否も見ておく。' },
              { title: '生活ルールと在寮期間', detail: '門限、外泊・帰省届、友人や家族の立ち入り、当番制の有無を確認する。最長入居期間（1年・2年など）と退寮後の住み替え時期も逆算しておく。' },
            ],
          },
        ],
        timelineSteps: [
          { step: '1', title: '募集要項・対象キャンパスを確認', detail: '大学の学生支援・国際交流ページで、自分の入試区分・所属キャンパスが対象の寮と募集日程を確認します。' },
          { step: '2', title: '必要書類をそろえて期限内に出願', detail: '志望理由書や家計関連書類（源泉徴収票・所得証明書など）が必要な場合は取り寄せに日数がかかるため早めに準備します。' },
          { step: '3', title: '結果発表・入寮手続きと併願判断', detail: '入寮許可が出たら誓約書・初期費用の納付期限と入寮日を確認します。補欠・選外の場合はすぐに民間賃貸や提携学生会館へ切り替えます。' },
        ],
        checklist: {
          title: '学生寮を出願する前に確認',
          items: [
            '自分の入試区分・所属キャンパスが募集対象に入っている',
            '家賃・光熱費・食費・通信費込みの年間総額を賃貸と比較した',
            '最長在寮期間と退寮後の住み替え計画を想定した',
            '選外だった場合の民間賃貸・提携物件の候補を控えている',
          ],
        },
        callout: {
          tone: 'tip',
          title: '寮と一人暮らしを同じ条件で比べるコツ',
          body: '月額の見た目だけでなく「家賃・寮費 ＋ 光熱費・通信費 ＋ 食費 ＋ 通学費 ＋ 初期費用（年割り）」で並べると比較しやすくなります。\n家具・家電付きの寮は初年度の出費を抑えやすい一方、退寮して賃貸へ移る年の初期費用もあらかじめ見込んでおくと安心です。',
        },
        links: [officialSite],
      },
      {
        id: 'housing_contract',
        heading: '内見から契約までに聞くこと',
        subsections: [
          {
            id: 'housing_viewing',
            heading: '内見｜写真と実際の暮らしを照合',
            paragraphs: ['駅から物件まで実際に歩きます。内見には、家具や家電を置く場所と搬入経路を測れるようにメジャーを持っていきましょう。'],
            photo: GUIDE_PHOTOS.housingViewing,
            bullets: [
              { title: '周辺と共用部', detail: '夜間の街灯、交通量、スーパー、自転車置場、道路や共用部からの音を確認する。' },
              { title: '室内の設備', detail: '携帯の電波、水回りのにおい、窓の結露、冷蔵庫と洗濯機の置き場所を確認する。' },
            ],
          },
          { id: 'housing_quotes', heading: '見積書｜項目ごとの金額と期限を確認', paragraphs: ['「支払期限」「必須か任意か」「いつ発生するか」を項目ごとに聞きます。学生証や合格通知、保証人・保証会社の要件、申込から審査にかかる日数、鍵の受取日を控えます。留学生は必要書類や対応言語を早めに確認します。'] },
          { id: 'housing_sign', heading: '契約｜入居中と退去時の条件を確認', paragraphs: ['契約書と重要事項説明書を読み、解約予告、違約金、清掃・原状回復の特約、禁止事項、設備が故障したときの連絡先を確認します。口頭で説明された条件は書面で確認し、契約書・明細・領収書を保存します。'] },
        ],
        callout: {
          tone: 'info',
          title: '不動産会社に聞くときの例',
          body: '毎月かかる費用と更新時の費用を教えてください。\n\n退去時の清掃費と短期解約時の費用はそれぞれいくらですか。契約書の該当箇所も教えてください。',
        },
        links: [{ label: '賃貸借契約の注意点', description: '契約書類と入居時の記録を確認する（国民生活センター）', url: 'https://www.kokusen.go.jp/news/data/n-20220303_1.html' }],
      },
      {
        id: 'housing_move',
        heading: '入居前から初日までのチェックリスト',
        photo: GUIDE_PHOTOS.housing,
        timelineSteps: [
          { step: '1', title: '鍵・ライフライン・搬入の日時を合わせる', detail: '鍵の受取方法、引っ越し車の停車場所、エレベーターの利用、電気・ガス・水道と通信の開始手続きを確認します。立会いや工事が必要な場合は予約します。' },
          { step: '2', title: '家具を運ぶ前に部屋の状態を記録', detail: '壁、床、窓、浴室、設備の傷・汚れを、部屋全体と接写の両方で撮ります。日付・箇所・状態を控え、管理会社の指定方法と期限に従って共有し、送信記録を保存します。' },
          { step: '3', title: '住所変更と生活の案内を確認', detail: '市区町村の窓口、大学への住所変更、郵便物の転送を確認します。ごみの曜日、分別、共用部利用のルールと管理会社の連絡先を控えます。' },
        ],
        checklist: {
          title: '引っ越し当日に確認',
          items: ['鍵の本数を確認した', '水漏れ、照明、給湯、換気を確認した', '入居時点の写真を保存し、指示に従って提出した', '契約書、見積書、設備の連絡先をすぐ取り出せる'],
        },
      },
      {
        id: 'housing_move_out',
        heading: '退去の連絡から精算まで',
        paragraphs: [
          '退去日を決める前に、契約書の解約予告期限（学生寮の場合は退寮届の提出期限）と指定の連絡方法を確認します。管理会社や寮の窓口に退去立会いと鍵返却を相談し、粗大ごみ、ライフライン停止、引っ越し、転送を日程に入れます。',
          '家具を運び出したら入居時と同じ箇所を撮影します。立会いでは確認した箇所と状態を記録し、請求書が届いたら内訳を入居時の記録・契約書と照らし合わせます。説明が必要な項目は、箇所と金額を示して管理会社に問い合わせましょう。',
        ],
        links: [
          { label: '退去・原状回復のQ&A', description: '費用負担や入退去時の確認方法を調べる（国土交通省）', url: 'https://www.mlit.go.jp/jutakukentiku/house/jutakukentiku_house_tk3_000024.html' },
          { label: '賃貸住宅の原状回復に関する相談先', description: '請求内容が分からないときの相談先を確認する（国民生活センター）', url: 'https://www.kokusen.go.jp/news/data/n-20260217_1.html' },
        ],
      },
    ],
    faqs: [
      { q: '学生寮の抽選に落ちた場合はどうすればいいですか？', a: '合格発表直後は賃貸の空きが動きやすいため、寮の結果を待つ間にも大学提携の学生会館や生協・不動産会社の候補を2〜3件控えておくと切り替えがスムーズです。提携物件では合格前予約やキャンセル待ち制度が使える場合もあります。' },
      { q: '食事付きの学生寮と自炊の賃貸、どちらが合っていますか？', a: '1限が多い・部活やバイトで帰宅が遅くなりやすい場合は、食事付き寮や学食に近い立地だと生活リズムが安定しやすくなります。反対に食の好みがはっきりしている、友人や家族を自由に招きたい、静かな完全個室を優先したい場合は民間賃貸が向いています。' },
      { q: 'オンライン内見しかできないときは？', a: '撮影日時と部屋番号を確認し、玄関から部屋まで、窓の外、共用部をつなげて見せてもらいます。家具の搬入口、携帯の電波、騒音、昼と夜の周辺環境など確認できなかった項目は書き出して質問しましょう。' },
      { q: '入居後に故障や水漏れに気づいたら？', a: '場所と発見日時、状況を記録し、契約書に記載の緊急連絡先や管理会社へ連絡します。修理を頼む前に、誰が手配するか、対応までに行うことを確認してください。' },
      { q: '退去時の請求に心当たりがないときは？', a: '請求箇所・作業内容・金額の内訳を求め、契約書・立会い時の記録・入居時の写真と比較します。解決しない場合はガイド内の消費生活相談の案内を参照してください。' },
    ],
  };


  const guidePosts: PostItem[] = [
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
        {
          id: 'intro_course_search',
          label: '時間割・授業を検索',
          kind: 'course_search',
          primary: true,
        },
        {
          id: 'intro_compose_freshman',
          label: '新入生板に最初の投稿を書く',
          kind: 'compose_board',
          targetBoard: '新入生板',
        },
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
        {
          id: 'rishu_course_search',
          label: '時間割・授業を検索',
          kind: 'course_search',
          primary: true,
        },
        {
          id: 'rishu_open_board',
          label: '履修・過去問板を見る',
          kind: 'open_board',
          targetBoard: '履修・過去問',
        },
        {
          id: 'rishu_compose_freshman',
          label: '新入生板で履修を質問する',
          kind: 'compose_board',
          targetBoard: '新入生板',
        },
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
        {
          id: 'life_compose_freshman',
          label: '新入生板で質問する',
          kind: 'compose_board',
          targetBoard: '新入生板',
          primary: true,
        },
        {
          id: 'life_open_any',
          label: '何でも板を見る',
          kind: 'open_board',
          targetBoard: '何でも板',
        },
        {
          id: 'life_cafeteria_url',
          label: '学食案内を開く',
          kind: 'external_url',
          url: convenience.cafeteriaUrl,
        },
        {
          id: 'life_official_url',
          label: '大学公式サイト',
          kind: 'external_url',
          url: convenience.officialRootUrl,
        },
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
        {
          id: 'howto_course_search',
          label: '時間割・授業を検索',
          kind: 'course_search',
          primary: true,
        },
        {
          id: 'howto_compose_freshman',
          label: '新入生板に最初の投稿を書く',
          kind: 'compose_board',
          targetBoard: '新入生板',
        },
        {
          id: 'howto_open_any',
          label: '何でも板を見る',
          kind: 'open_board',
          targetBoard: '何でも板',
        },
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
        {
          id: 'housing_compose',
          label: '何でも板で住まいについて質問する',
          kind: 'compose_board',
          targetBoard: '何でも板',
          primary: true,
        },
      ],
    },
  ];

  return guidePosts;
}
