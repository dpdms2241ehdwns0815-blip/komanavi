/**
 * Phase A3/A4: Daangn-Style 3+ Campus Groups & Open Chat Domain Logic
 *
 * Legal & Safety Invariant:
 * - Mixed-gender campus meetups/groups MUST have maxMembers >= 3 (2-person mixed matching is forbidden).
 * - Strictly non-dating academic / career / hobby / free-slot student community.
 * Domain types and static constants live in campusGroups.constants.ts.
 */

// @ts-expect-error TS5097: Node's test runner needs the explicit TypeScript extension.
import { BLOCKED_GROUP_PATTERNS, CAMPUS_GROUP_CATEGORIES, DEMO_CAMPUS_GROUP_IDS, MANNER_FEEDBACK_OPTIONS, MIN_CAMPUS_GROUP_MEMBERS, MIN_HOST_MANNER_TEMP } from './campusGroups.constants.ts';
import type { CampusGroupCategory, CampusGroupRoom, ClubExtrasData, ClubMemberProfile, ClubMemberRole, CreateCampusGroupInput, MannerFeedbackId, RankedCampusGroup, CircleBadgeTone } from './campusGroups.constants.ts';

// @ts-expect-error TS5097: Node's test runner needs the explicit TypeScript extension.
export { CIRCLE_BADGE_OPTIONS, CAMPUS_GROUP_CATEGORIES, MIN_CAMPUS_GROUP_MEMBERS, MIN_MIXED_GENDER_GROUP_MEMBERS, MANNER_FEEDBACK_OPTIONS, MIN_HOST_MANNER_TEMP, DEMO_CAMPUS_GROUP_IDS } from './campusGroups.constants.ts';
export type { CampusGroupCategory, CampusGroupGenderPolicy, CampusOpenChatMsgType, CampusOpenChatMessage, ClubMemberRole, ClubMemberProfile, ClubJoinRequest, ClubMeetupSchedule, ClubBoardComment, ClubBoardPost, ClubPollOption, ClubPoll, CircleBadgeTone, CircleBadgeConfig, ClubExtrasData, CampusGroupRoom, CreateCampusGroupInput, MannerFeedbackId, RankedCampusGroup } from './campusGroups.constants.ts';

export function getCircleBadgeClass(tone?: CircleBadgeTone): string {
  switch (tone) {
    case 'blue':
      return 'crayon-blue-badge';
    case 'yellow':
      return 'crayon-yellow-badge';
    case 'green':
      return 'crayon-green-badge';
    case 'pink':
      return 'crayon-pink-badge';
    case 'purple':
      return 'crayon-purple-badge';
    case 'amber':
      return 'crayon-amber-badge';
    default:
      return 'crayon-neutral-badge';
  }
}

export function validateCampusGroupDraft(
  draft: CreateCampusGroupInput
): { ok: true } | { ok: false; code: string; error: string } {
  const title = (draft.title ?? '').trim();
  const desc = (draft.description ?? '').trim();

  if (title.length < 4 || title.length > 48) {
    return {
      ok: false,
      code: 'INVALID_TITLE_LENGTH',
      error: '募集タイトルは4〜48文字で入力してください。',
    };
  }
  if (desc.length < 8 || desc.length > 500) {
    return {
      ok: false,
      code: 'INVALID_DESC_LENGTH',
      error: '紹介文は8〜500文字で入力してください。',
    };
  }

  const combined = `${title} ${desc}`;
  for (const rule of BLOCKED_GROUP_PATTERNS) {
    if (rule.re.test(combined)) {
      return {
        ok: false,
        code: 'SAFETY_POLICY_VIOLATION',
        error: rule.message,
      };
    }
  }

  const unlimited = Boolean(draft.isUnlimited || draft.maxMembers === 0);

  // Strict non-dating invariant: all open campus groups require at least 3 members (never 2-person matching)
  if (!unlimited && (!Number.isInteger(draft.maxMembers) || draft.maxMembers < MIN_CAMPUS_GROUP_MEMBERS)) {
    return {
      ok: false,
      code: 'MIN_3_REQUIRED_FOR_MIXED',
      error: 'グループチャットは3名以上（または無制限）でのみ作成できます。2名募集は不可です。',
    };
  }

  if (!unlimited && draft.maxMembers > 2_147_483_647) {
    return {
      ok: false,
      code: 'INVALID_CAPACITY',
      error: '募集人数は3名以上の整数、または無制限に設定してください。',
    };
  }

  return { ok: true };
}

export function buildDefaultCampusGroups(universityName: string): CampusGroupRoom[] {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const agoIso = (mins: number) => new Date(nowMs - mins * 60_000).toISOString();
  return [
    {
      id: 'cg_study_lib',
      universityName,
      category: '勉強・試験',
      title: '空きコマ図書館もくもく勉強会',
      description: 'テスト前・レポート課題を進めたい学生が空きコマや放課後にゆるく集まるグループです。日程を立てて自由に集合できます。',
      campusSpot: '中央図書館 2F ラーニングコモンズ',
      scheduleLabel: '水曜3限・随時開催',
      genderPolicy: 'mixed_3plus',
      minMembers: 3,
      maxMembers: 20,
      memberNames: ['はるか（法3）', 'けんた（経済2）', 'みお（文2）', 'そうた（情報2）'],
      hostName: 'はるか',
      hostTrustTemp: 84,
      joined: false,
      autoArchiveHours: 0,
      isPersistentClub: true,
      establishedLabel: '2026年4月 開設',
      targetConditionLabel: '全学部 · 1〜4回生歓迎',
      interestCount: 9,
      aiSummaryHeadline: 'レポート・試験対策を一緒に頑張るスタディグループです',
      aiSummaryBody: '図書館2Fでのもくもく作業を中心に、メンバーが空きコマに合わせて「突発集合」や日程を立てて集まっています。試験前の過去問情報シェアも活発です。',
      hostIntro: '法学部3回生のはるかです！一人で勉強すると集中が切れやすいので作りました。無言作業も雑談休憩も大歓迎です。',
      pinnedAnnouncement: '初回参加の方は掲示板の「参加あいさつ」に履修中の科目や目標をひとこと残してください！',
      members: [
        { id: 'm_1', name: 'はるか', campusMeta: '法学部 3回生', intro: '公務員試験と期末レポートを並行中。', preferredTime: '平日午後', role: 'manager', verifiedLabel: '在学メール認証済', joinedAt: '2026-04-10' },
        { id: 'm_2', name: 'けんた', campusMeta: '経済学部 2回生', intro: 'マクロ経済と統計学をメインに勉強してます。', preferredTime: '空きコマ', role: 'sub_manager', verifiedLabel: '在学メール認証済', joinedAt: '2026-05-02' },
        { id: 'm_3', name: 'みお', campusMeta: '文学部 2回生', intro: 'TOEIC 800点目標です！', preferredTime: 'いつでも', role: 'member', verifiedLabel: '在学メール認証済', joinedAt: '2026-06-14' },
        { id: 'm_4', name: 'そうた', campusMeta: '情報理工学部 2回生', intro: '課題・プログラミング演習を進める用。', preferredTime: '平日午後', role: 'member', verifiedLabel: '在学メール認証済', joinedAt: '2026-09-21' },
      ],
      schedules: [
        {
          id: 'sch_lib_1',
          title: '水曜3限 図書館2F 窓側集合もくもく会',
          dateMonth: '12月',
          dateDay: '9',
          dateWeekday: '水',
          timeLabel: '13:00〜14:30',
          location: '中央図書館 2F ラーニングコモンズ',
          maxParticipants: 8,
          participants: ['はるか', 'けんた', 'みお'],
          creatorName: 'はるか',
          kind: 'schedule',
          status: 'open',
          createdAt: nowIso,
        },
        {
          id: 'sch_lib_0',
          title: '中間レポート集中タイム',
          dateMonth: '11月',
          dateDay: '25',
          dateWeekday: '水',
          timeLabel: '14:40〜16:10',
          location: '図書館 グループ学習室B',
          maxParticipants: 6,
          participants: ['はるか', 'けんた', 'そうた', 'みお'],
          creatorName: 'けんた',
          kind: 'schedule',
          status: 'ended',
          createdAt: nowIso,
        },
      ],
      boardPosts: [
        {
          id: 'bp_lib_1',
          category: '参加あいさつ',
          authorName: 'みお',
          authorMeta: '文学部 2回生',
          timeLabel: '3日前',
          questionPrompt: 'Q. 今学期特に力を入れたい科目や目標は？',
          body: 'TOEIC対策とゼミの発表資料づくりを計画的に進めたいです！よろしくお願いします。',
          likes: 3,
          views: 14,
          comments: [{ id: 'bc_1', authorName: 'はるか', authorMeta: 'マネージャー', body: 'ようこそ！水曜3限によく集まっているのでぜひ来てください！', timeLabel: '3日前' }],
        },
        {
          id: 'bp_lib_2',
          category: '自由掲示板',
          authorName: 'けんた',
          authorMeta: '経済学部 2回生',
          timeLabel: '1日前',
          body: '図書館2Fのコンセント付き窓側席、今週テスト前でも13時前なら結構空いてました共有です！',
          likes: 5,
          views: 19,
          comments: [],
        },
      ],
      polls: [],
      messages: [
        {
          id: 'cgm_1',
          senderName: 'はるか',
          senderMeta: 'マネージャー · 法学部 3年',
          text: '水曜3限、図書館2Fに集まる予定を立てました！途中参加・途中退出も自由です。',
          time: '10:15',
          createdAtIso: agoIso(22),
        },
        {
          id: 'cgm_2',
          senderName: 'けんた',
          senderMeta: '副マネージャー · 経済学部 2年',
          text: '日程参加しました！他の曜日で合える人いたら「突発集合」や「日程」から気軽に立ててください〜',
          time: '10:28',
          createdAtIso: agoIso(8),
        },
      ],
      createdAt: nowIso,
    },
    {
      id: 'cg_career_es',
      universityName,
      category: '就活・ゼミ',
      title: '27卒・28卒 ES添削＆インターン相談グループ',
      description: '志望業界不問でESの見せ合い・GD練習・院試相談をする学内グループです。メンバー同士で模擬GD日程も組めます。勧誘禁止。',
      campusSpot: 'キャリアセンター前ラウンジ / オンライン併用',
      scheduleLabel: '毎週木曜・随時相談',
      genderPolicy: 'mixed_3plus',
      minMembers: 3,
      maxMembers: 30,
      memberNames: ['だいき（経営3）', 'あおい（国関3）', 'りく（理工3）', 'ゆい（法3）', 'はるか（法3）', 'たくみ（情報3）'],
      hostName: 'だいき',
      hostTrustTemp: 91,
      joined: false,
      autoArchiveHours: 0,
      isPersistentClub: true,
      establishedLabel: '2026年5月 開設',
      targetConditionLabel: '27卒・28卒中心 · 全学部',
      interestCount: 12,
      aiSummaryHeadline: 'ES相互添削と模擬GD・インターン情報交換の学内コミュニティ',
      aiSummaryBody: '週1のラウンジ相談のほか、オンラインでのES添削会やGD練習会をメンバーが自由に企画しています。初めて就活を始める方も歓迎の雰囲気です。',
      hostIntro: '経営学部3回生のだいきです。1人で情報収集すると偏るので、学内で助け合える場として運営しています。',
      members: [
        { id: 'mc_1', name: 'だいき', campusMeta: '経営学部 3回生', intro: 'コンサル・IT志望。ES添削できます！', preferredTime: '平日午後', role: 'manager', verifiedLabel: '在学メール認証済', joinedAt: '2026-05-01' },
        { id: 'mc_2', name: 'あおい', campusMeta: '国際関係学部 3回生', intro: 'メーカー・商社志望。英語面接対策も。', preferredTime: 'いつでも', role: 'sub_manager', verifiedLabel: '在学メール認証済', joinedAt: '2026-05-12' },
        { id: 'mc_3', name: 'りく', campusMeta: '理工学部 3回生', intro: '技術職・院進と迷い中。', preferredTime: '空きコマ', role: 'member', verifiedLabel: '在学メール認証済', joinedAt: '2026-06-08' },
      ],
      schedules: [
        {
          id: 'sch_es_1',
          title: '冬インターン向け 30分模擬GD練習',
          dateMonth: '12月',
          dateDay: '11',
          dateWeekday: '金',
          timeLabel: '16:30〜17:30',
          location: 'キャリアセンター前ラウンジ',
          maxParticipants: 6,
          participants: ['だいき', 'あおい', 'りく', 'ゆい'],
          creatorName: 'だいき',
          kind: 'schedule',
          status: 'open',
          createdAt: nowIso,
        },
      ],
      boardPosts: [
        {
          id: 'bp_es_1',
          category: '参加あいさつ',
          authorName: 'りく',
          authorMeta: '理工学部 3回生',
          timeLabel: '5日前',
          questionPrompt: 'Q. 興味のある業界や相談したいことは？',
          body: 'エンジニア職インターンと大学院進学のバランスについて話したいです！',
          likes: 4,
          views: 17,
          comments: [],
        },
      ],
      polls: [],
      messages: [
        {
          id: 'cgm_3',
          senderName: 'だいき',
          senderMeta: 'マネージャー · 経営学部 3年',
          text: '冬インターン締切まとめました！金曜夕方に模擬GD練習するので、参加したい方は日程カードからどうぞ。',
          time: '昨日',
          createdAtIso: agoIso(60 * 26),
        },
      ],
      createdAt: nowIso,
    },
    {
      id: 'cg_lunch_cafe',
      universityName,
      category: 'ごはん・カフェ',
      title: '昼休み学食＆キャンパス周辺カフェ開拓隊',
      description: '1人飯になりがちな昼休みや空きコマに、メンバー同士で「今ヒマな人ランチ行こ！」と突発集合できるグループです。',
      campusSpot: '生協カフェテラス集合',
      scheduleLabel: '昼休み・空きコマ随時',
      genderPolicy: 'mixed_3plus',
      minMembers: 3,
      maxMembers: 15,
      memberNames: ['さくら（産社2）', 'そうた（映像2）', 'ゆうな（心理1）'],
      hostName: 'さくら',
      hostTrustTemp: 79,
      joined: false,
      autoArchiveHours: 0,
      isPersistentClub: true,
      establishedLabel: '2026年6月 開設',
      targetConditionLabel: '空きコマ・昼休みに動ける学生',
      interestCount: 7,
      aiSummaryHeadline: '昼休みや空きコマに気軽に3人以上でランチ・カフェに行くグループ',
      aiSummaryBody: 'その日の気分で生協や周辺カフェに集まる「突発集合（ライトニング）」がメイン。1回生から参加しやすい穏やかな空気感です。',
      hostIntro: '産社2回生のさくらです！新歓期が終わっても気軽に昼ごはん仲間が見つかる場所にしたくて立ち上げました。',
      members: [
        { id: 'ml_1', name: 'さくら', campusMeta: '産業社会学部 2回生', intro: '甘いものとハンドドリップ好きです。', preferredTime: 'いつでも', role: 'manager', verifiedLabel: '在学メール認証済', joinedAt: '2026-06-01' },
        { id: 'ml_2', name: 'そうた', campusMeta: '映像学部 2回生', intro: 'ラーメンと喫茶店巡りが趣味。', preferredTime: '空きコマ', role: 'member', verifiedLabel: '在学メール認証済', joinedAt: '2026-06-19' },
        { id: 'ml_3', name: 'ゆうな', campusMeta: '総合心理学部 1回生', intro: '大学近くの穴場カフェ知りたいです！', preferredTime: '平日午後', role: 'member', verifiedLabel: '在学メール認証済', joinedAt: '2026-09-15' },
      ],
      schedules: [
        {
          id: 'sch_lunch_1',
          title: '正門前ロースタリー 3限空きカフェ',
          dateMonth: '12月',
          dateDay: '10',
          dateWeekday: '木',
          timeLabel: '13:00〜14:00',
          location: '生協カフェテラス集合',
          maxParticipants: 5,
          participants: ['さくら', 'ゆうな'],
          creatorName: 'さくら',
          kind: 'lightning',
          status: 'open',
          createdAt: nowIso,
        },
      ],
      boardPosts: [
        {
          id: 'bp_lunch_1',
          category: '参加あいさつ',
          authorName: 'ゆうな',
          authorMeta: '総合心理学部 1回生',
          timeLabel: '2日前',
          questionPrompt: 'Q. 好きな学食メニューやカフェの雰囲気は？',
          body: '抹茶ラテと静かなカフェが好きです！木曜午後よく空いてます。',
          likes: 2,
          views: 8,
          comments: [],
        },
      ],
      polls: [],
      messages: [
        {
          id: 'cgm_4',
          senderName: 'さくら',
          senderMeta: 'マネージャー · 産業社会学部 2年',
          text: '今日や木曜3限空いてる人、チャット上の「突発集合」ボタンからいつでも誘ってみてください〜！',
          time: '11:05',
          createdAtIso: agoIso(45),
        },
      ],
      createdAt: nowIso,
    },
    {
      id: 'cg_hobby_photo',
      universityName,
      category: '趣味・サークル',
      title: 'カメラ・建築散歩・コーヒー放課後クラブ',
      description: 'スマホ写真からフィルムカメラまでOK。放課後や週末にキャンパス周辺を撮って共有するホビーグループです。',
      campusSpot: '正門前ロータリー集合',
      scheduleLabel: '金曜夕方・不定期開催',
      genderPolicy: 'mixed_3plus',
      minMembers: 3,
      maxMembers: 0,
      isUnlimited: true,
      memberNames: ['れん（理工2）', 'ひかり（文2）', 'たくみ（情報3）'],
      hostName: 'れん',
      hostTrustTemp: 82,
      joined: false,
      autoArchiveHours: 0,
      isPersistentClub: true,
      establishedLabel: '2026年5月 開設',
      targetConditionLabel: '定員無制限 · カメラ初心者歓迎',
      interestCount: 15,
      aiSummaryHeadline: '写真・散歩・コーヒーをゆるく楽しむ人数無制限サークル',
      aiSummaryBody: '機材不問で、金曜放課後の散歩や週末の展示会めぐりなどメンバー発案の日程も多数開催されています。',
      hostIntro: '理工2年のれんです。フィルムカメラを持ち歩いてます。スマホ撮影の人も大歓迎なのでぜひ！',
      members: [
        { id: 'mh_1', name: 'れん', campusMeta: '理工学部 2回生', intro: 'オールドレンズと珈琲が好きです。', preferredTime: 'いつでも', role: 'manager', verifiedLabel: '在学メール認証済', joinedAt: '2026-05-18' },
        { id: 'mh_2', name: 'ひかり', campusMeta: '文学部 2回生', intro: '美術館と建築散歩メインです。', preferredTime: '平日午後', role: 'member', verifiedLabel: '在学メール認証済', joinedAt: '2026-07-02' },
        { id: 'mh_3', name: 'たくみ', campusMeta: '情報理工学部 3回生', intro: '夜景スナップ撮ってます。', preferredTime: 'いつでも', role: 'member', verifiedLabel: '在学メール認証済', joinedAt: '2026-08-22' },
      ],
      schedules: [
        {
          id: 'sch_photo_1',
          title: '金曜夕方 キャンパス建築スナップ散歩',
          dateMonth: '12月',
          dateDay: '11',
          dateWeekday: '金',
          timeLabel: '16:30〜18:00',
          location: '正門前ロータリー集合',
          maxParticipants: 10,
          participants: ['れん', 'ひかり'],
          creatorName: 'れん',
          kind: 'schedule',
          status: 'open',
          createdAt: nowIso,
        },
      ],
      boardPosts: [],
      polls: [],
      messages: [
        {
          id: 'cgm_5',
          senderName: 'れん',
          senderMeta: 'マネージャー · 理工学部 2年',
          text: '今週金曜の夕方に撮影散歩します！初心者の方も「日程」から参加ボタンを押して合流しましょう。',
          time: '09:40',
          createdAtIso: agoIso(180),
        },
      ],
      createdAt: nowIso,
    },
    {
      id: 'cg_free_boardgame',
      universityName,
      category: '空きコマ',
      title: '空きコマ・放課後ボドゲ＆カードゲーム会',
      description: '2〜4限の空きコマや5限後に学生会館ラウンジで軽めのボドゲ（コードネーム・ラブレター等）を囲むグループです。1人参加歓迎！',
      campusSpot: '学生会館 2F ラウンジ',
      scheduleLabel: '火・木 3限空き / 金曜17時',
      genderPolicy: 'mixed_3plus',
      minMembers: 3,
      maxMembers: 16,
      memberNames: ['たくみ（情報2）', 'ゆい（法3）', 'みお（国関3）', 'だいき（政策3）'],
      hostName: 'たくみ',
      hostTrustTemp: 86,
      joined: false,
      autoArchiveHours: 0,
      isPersistentClub: true,
      establishedLabel: '2026年5月 開設',
      targetConditionLabel: '初心者歓迎 · 途中抜OK',
      interestCount: 11,
      aiSummaryHeadline: '空きコマにサクッと1ゲーム遊べるボドゲ交流グループ',
      aiSummaryBody: 'ルールが簡単なボードゲーム中心で初対面でもすぐ打ち解けやすい雰囲気です。突発集合の募集もよく立っています。',
      hostIntro: '情報理工2年のたくみです！空きコマ90分を持て余しがちなので作りました。見学だけでもどうぞ🎲',
      members: [
        { id: 'mb_1', name: 'たくみ', campusMeta: '情報理工学部 2回生', intro: 'カタンとコードネームが好きです。', preferredTime: '空きコマ', role: 'manager', verifiedLabel: '在学メール認証済', joinedAt: '2026-05-09' },
        { id: 'mb_2', name: 'ゆい', campusMeta: '法学部 3回生', intro: '初心者ですが毎回楽しんでます！', preferredTime: '平日午後', role: 'sub_manager', verifiedLabel: '在学メール認証済', joinedAt: '2026-06-03' },
        { id: 'mb_3', name: 'だいき', campusMeta: '政策科学部 3回生', intro: 'ボドゲとマーダーミステリー好き。', preferredTime: 'いつでも', role: 'member', verifiedLabel: '在学メール認証済', joinedAt: '2026-07-11' },
      ],
      schedules: [
        {
          id: 'sch_bg_1',
          title: '金曜17:00〜 体験ボドゲ会（初心者歓迎）',
          dateMonth: '12月',
          dateDay: '11',
          dateWeekday: '金',
          timeLabel: '17:00〜18:30',
          location: '学生会館 204',
          maxParticipants: 8,
          participants: ['たくみ', 'ゆい', 'だいき'],
          creatorName: 'たくみ',
          kind: 'schedule',
          status: 'open',
          createdAt: nowIso,
        },
      ],
      boardPosts: [],
      polls: [],
      messages: [
        {
          id: 'cgm_6',
          senderName: 'たくみ',
          senderMeta: 'マネージャー · 情報理工 2年',
          text: '今週金曜の体験会、現在3名参加予定です！ルール説明からやるので1人でも気軽にどうぞ〜',
          time: '10:50',
          createdAtIso: agoIso(16),
        },
      ],
      createdAt: nowIso,
    },
    {
      id: 'cg_run_sports',
      universityName,
      category: 'スポーツ・運動',
      title: '放課後ゆるラン＆体育館バドミントン部',
      description: '運動不足解消に放課後30分だけ走ったり、体育館の開放時間にバドミントンや卓球をするカジュアルスポーツグループです。',
      campusSpot: '総合体育館・鴨川沿い',
      scheduleLabel: '水・金 5限後',
      genderPolicy: 'mixed_3plus',
      minMembers: 3,
      maxMembers: 24,
      memberNames: ['けんた（経済2）', 'たいち（経営2）', 'ひなた（経済2）'],
      hostName: 'けんた',
      hostTrustTemp: 81,
      joined: false,
      autoArchiveHours: 0,
      isPersistentClub: true,
      establishedLabel: '2026年6月 開設',
      targetConditionLabel: '運動初心者・マイペース参加OK',
      interestCount: 10,
      aiSummaryHeadline: 'テスト前の運動不足を解消する放課後カジュアルスポーツ会',
      aiSummaryBody: 'ガチ勢向けではなく、授業終わりに軽く体を動かしたい学生中心です。ラケット貸出あり。',
      hostIntro: '経済2年のけんたです！週1〜2回ゆるく運動してリフレッシュしましょう〜',
      members: [
        { id: 'ms_1', name: 'けんた', campusMeta: '経済学部 2回生', intro: '5kmゆるラン派です。', preferredTime: '夕方', role: 'manager', verifiedLabel: '在学メール認証済', joinedAt: '2026-06-15' },
        { id: 'ms_2', name: 'たいち', campusMeta: '経営学部 2回生', intro: 'バドミントン初心者歓迎！', preferredTime: '金曜放課後', role: 'member', verifiedLabel: '在学メール認証済', joinedAt: '2026-07-04' },
        { id: 'ms_3', name: 'ひなた', campusMeta: '経済学部 2回生', intro: 'たまに卓球と散歩参加してます。', preferredTime: '水曜夕方', role: 'member', verifiedLabel: '在学メール認証済', joinedAt: '2026-08-19' },
      ],
      schedules: [],
      boardPosts: [],
      polls: [],
      messages: [
        {
          id: 'cgm_7',
          senderName: 'けんた',
          senderMeta: 'マネージャー · 経済学部 2年',
          text: '水曜5限終わり、涼しくなってきたので4kmくらい軽く走りませんか〜？',
          time: '昨日',
          createdAtIso: agoIso(60 * 50),
        },
      ],
      createdAt: nowIso,
    },
    {
      id: 'cg_lang_exchange',
      universityName,
      category: '留学・語学',
      title: '放課後TOEIC・英会話ランチコミュニティ',
      description: '留学志望・英語スピーキングを伸ばしたい学生で週1集まる語学グループです。IELTS・TOEFL対策の情報交換も歓迎！',
      campusSpot: '国際交流ラウンジ',
      scheduleLabel: '火曜昼休み・木曜4限',
      genderPolicy: 'mixed_3plus',
      minMembers: 3,
      maxMembers: 18,
      memberNames: ['あおい（国関3）', 'けんじ（法3）', 'みお（文2）'],
      hostName: 'あおい',
      hostTrustTemp: 85,
      joined: false,
      autoArchiveHours: 0,
      isPersistentClub: true,
      establishedLabel: '2026年5月 開設',
      targetConditionLabel: '語学初心者〜留学志望まで全学部歓迎',
      interestCount: 11,
      aiSummaryHeadline: '英語会話と留学・資格試験の情報交換をする語学コミュニティ',
      aiSummaryBody: '初心者でも英語・日本語ミックスで気軽に話せる落ち着いた会です。',
      hostIntro: '国関3年のあおいです！留学に向けて日常的に英語を使う仲間を増やしたく作りました。',
      members: [
        { id: 'mlang_1', name: 'あおい', campusMeta: '国際関係学部 3回生', intro: '来秋交換留学予定。IELTS対策中！', preferredTime: '火曜昼休み', role: 'manager', verifiedLabel: '在学メール認証済', joinedAt: '2026-05-15' },
        { id: 'mlang_2', name: 'けんじ', campusMeta: '法学部 3回生', intro: 'TOEIC800点目指してます。', preferredTime: '木曜4限', role: 'member', verifiedLabel: '在学メール認証済', joinedAt: '2026-06-20' },
      ],
      schedules: [],
      boardPosts: [],
      polls: [],
      messages: [
        {
          id: 'cgm_8',
          senderName: 'あおい',
          senderMeta: 'マネージャー · 国際関係学部 3年',
          text: '来週の火曜昼休み、国際ラウンジで30分フリートーク会やります！英語に自信なくても大丈夫です◎',
          time: '3時間前',
          createdAtIso: agoIso(180),
        },
      ],
      createdAt: nowIso,
    },
    {
      id: 'cg_dev_create',
      universityName,
      category: 'プログラミング・制作',
      title: '個人開発・ハッカソン＆アプリ制作もくもく会',
      description: 'Web・アプリ・デザイン制作や授業課題のコーディングを一緒に進めるグループです。初心者から開発経験者まで歓迎！',
      campusSpot: '情報棟コモンズ / オンライン',
      scheduleLabel: '水曜・金曜 放課後',
      genderPolicy: 'mixed_3plus',
      minMembers: 3,
      maxMembers: 20,
      memberNames: ['たくみ（情報3）', 'れん（理工2）', 'そうた（映像2）'],
      hostName: 'たくみ',
      hostTrustTemp: 88,
      joined: false,
      autoArchiveHours: 0,
      isPersistentClub: true,
      establishedLabel: '2026年6月 開設',
      targetConditionLabel: '学部不問 · HTML/Python/React初心者歓迎',
      interestCount: 14,
      aiSummaryHeadline: 'プログラミングやデザイン制作を進め合うクリエイティブグループ',
      aiSummaryBody: 'もくもく作業＋作ったものの見せ合い会を週1ペースで開催しています。',
      hostIntro: '情報3年のたくみです。1人で開発して詰まりがちな人、気軽に質問し合いましょう！',
      members: [
        { id: 'mdev_1', name: 'たくみ', campusMeta: '情報理工学部 3回生', intro: 'TypeScript / Next.js触ってます。', preferredTime: '金曜放課後', role: 'manager', verifiedLabel: '在学メール認証済', joinedAt: '2026-06-04' },
      ],
      schedules: [],
      boardPosts: [],
      polls: [],
      messages: [
        {
          id: 'cgm_9',
          senderName: 'たくみ',
          senderMeta: 'マネージャー · 情報理工学部 3年',
          text: '今週金曜16:30〜 情報棟で制作もくもく会やります！デザインや企画担当の方もぜひ〜',
          time: '5時間前',
          createdAtIso: agoIso(300),
        },
      ],
      createdAt: nowIso,
    },
    {
      id: 'cg_campus_exchange',
      universityName,
      category: '交流',
      title: '学部横断・新入生＆在学生カジュアル交流会',
      description: '学部や学年を越えてキャンパス内で雑談・履修相談・友達作りをするオープン交流グループです。1人参加も大歓迎！',
      campusSpot: '学生会館ラウンジ / 芝生ベンチ',
      scheduleLabel: '平日昼休み・空きコマ随時',
      genderPolicy: 'mixed_3plus',
      minMembers: 3,
      maxMembers: 30,
      memberNames: ['さくら（産社1）', 'はるか（法3）', 'みお（国関3）', 'たいち（経営2）'],
      hostName: 'さくら',
      hostTrustTemp: 87,
      joined: false,
      autoArchiveHours: 0,
      isPersistentClub: true,
      establishedLabel: '2026年4月 開設',
      targetConditionLabel: '全学部・全学年歓迎 · 1人参加OK',
      interestCount: 16,
      aiSummaryHeadline: '他学部・他学年の学生と気軽に話せるキャンパス交流コミュニティ',
      aiSummaryBody: '昼休みのおしゃべりや週末のイベント企画など、ゆるくつながれる雰囲気です。',
      hostIntro: '産社1回生のさくらです！他学部の友だちを増やしたくて作りました。気軽にチャットしてください〜',
      members: [
        { id: 'mex_1', name: 'さくら', campusMeta: '産業社会学部 1回生', intro: 'カフェ巡りと写真が好きです！', preferredTime: '空きコマ', role: 'manager', verifiedLabel: '在学メール認証済', joinedAt: '2026-04-12' },
        { id: 'mex_2', name: 'はるか', campusMeta: '法学部 3回生', intro: '履修相談とか乗れます〜', preferredTime: '昼休み', role: 'sub_manager', verifiedLabel: '在学メール認証済', joinedAt: '2026-04-18' },
        { id: 'mex_3', name: 'たいち', campusMeta: '経営学部 2回生', intro: '軽音とランニングしてます。', preferredTime: '放課後', role: 'member', verifiedLabel: '在学メール認証済', joinedAt: '2026-05-05' },
      ],
      schedules: [],
      boardPosts: [],
      polls: [],
      messages: [
        {
          id: 'cgm_10',
          senderName: 'さくら',
          senderMeta: 'マネージャー · 産業社会学部 1年',
          text: '今日の昼休み、時間ある方いたら生協前あたりで軽くお話ししませんか〜？',
          time: '14分前',
          createdAtIso: agoIso(14),
        },
      ],
      createdAt: nowIso,
    },
  ];
}

export function formatLastConversationLabel(
  room: Pick<CampusGroupRoom, 'messages' | 'createdAt'>,
  nowMs: number = Date.now()
): string {
  const lastMsg = room.messages[room.messages.length - 1];
  const formatDiffMs = (diffMs: number): string => {
    const safeMs = Math.max(0, diffMs);
    if (safeMs < 60_000) return 'たった今';
    const mins = Math.floor(safeMs / 60_000);
    if (mins < 60) return `${mins}分前`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}時間前`;
    const days = Math.floor(hours / 24);
    return `${days}日前`;
  };

  if (lastMsg?.createdAtIso) {
    const ms = Date.parse(lastMsg.createdAtIso);
    if (Number.isFinite(ms)) {
      return formatDiffMs(nowMs - ms);
    }
  }

  const rawTime = (lastMsg?.time ?? '').trim();
  if (rawTime === 'たった今' || rawTime === '今') return 'たった今';
  const minMatch = /^(\d+)\s*分前$/.exec(rawTime);
  if (minMatch) return `${Math.max(1, Number(minMatch[1]))}分前`;
  const hrMatch = /^(\d+)\s*時間前$/.exec(rawTime);
  if (hrMatch) return `${Math.max(1, Number(hrMatch[1]))}時間前`;
  if (rawTime === '昨日') return '1日前';
  const dayMatch = /^(\d+)\s*日前$/.exec(rawTime);
  if (dayMatch) return `${Math.max(1, Number(dayMatch[1]))}日前`;

  const hmMatch = /^(\d{1,2}):(\d{2})$/.exec(rawTime);
  if (hmMatch) {
    const d = new Date(nowMs);
    d.setHours(Number(hmMatch[1]), Number(hmMatch[2]), 0, 0);
    let diff = nowMs - d.getTime();
    if (diff < 0) diff += 24 * 60 * 60 * 1000;
    return formatDiffMs(diff);
  }

  const createdMs = Date.parse(room.createdAt);
  if (Number.isFinite(createdMs)) {
    return formatDiffMs(nowMs - createdMs);
  }
  return 'たった今';
}

export function normalizeActivityScore(raw: number): number {
  if (!Number.isFinite(raw)) return 70;
  // Smoothly migrate legacy fractional thermometer values (30.0..42.0°C) into 1..100 activity scores
  if (!Number.isInteger(raw) && raw >= 30 && raw <= 42) {
    const mapped = Math.round(((raw - 30) / 12) * 65 + 30);
    return Math.max(1, Math.min(100, mapped));
  }
  return Math.max(1, Math.min(100, Math.round(raw)));
}

export function loadCampusGroups(universityName: string, allowDemo: boolean = false): CampusGroupRoom[] {
  if (typeof window === 'undefined') return [];
  const key = `komanavi_campus_groups_v1_${universityName}`;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as CampusGroupRoom[];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (g) =>
          g &&
          typeof g.id === 'string' &&
          (/^cg_\d+$/.test(g.id) || (allowDemo && isDemoCampusGroupId(g.id))) &&
          Array.isArray(g.messages) &&
          Array.isArray(g.memberNames)
      )
      .map((g) => ({
        ...g,
        hostTrustTemp: normalizeActivityScore(g.hostTrustTemp),
      }));
  } catch {
    return [];
  }
}

export function saveCampusGroups(universityName: string, rooms: CampusGroupRoom[], allowDemo: boolean = false): void {
  if (typeof window === 'undefined') return;
  const key = `komanavi_campus_groups_v1_${universityName}`;
  try {
    const localOnly = rooms
      .filter((g) => /^cg_\d+$/.test(g.id) || (allowDemo && isDemoCampusGroupId(g.id)))
      .slice(0, 40);
    window.localStorage.setItem(key, JSON.stringify(localOnly));
  } catch {
    // ignore storage quota errors
  }
}

export function applyMannerFeedback(currentScore: number, feedbackId: MannerFeedbackId): number {
  const opt = MANNER_FEEDBACK_OPTIONS.find((o) => o.id === feedbackId);
  const base = normalizeActivityScore(currentScore);
  if (!opt) return base;
  return Math.max(1, Math.min(100, Math.round(base + opt.delta)));
}

export function canHostCampusGroup(activityScore: number): boolean {
  return normalizeActivityScore(activityScore) >= MIN_HOST_MANNER_TEMP;
}

export function isGroupAutoArchived(group: CampusGroupRoom, nowMs: number = Date.now()): boolean {
  if (group.archived) return true;
  if (group.autoArchiveHours === 0 || (group.isPersistentClub && !(group.autoArchiveHours > 0))) {
    return false;
  }
  return nowMs >= getGroupArchiveTime(group);
}

function getGroupArchiveTime(group: CampusGroupRoom): number {
  return group.autoArchiveAt ? Date.parse(group.autoArchiveAt)
    : Date.parse(group.createdAt) + Math.max(1, group.autoArchiveHours || 24) * 3_600_000;
}

export function loadClubExtrasMap(universityName: string): Record<string, ClubExtrasData> {
  if (typeof window === 'undefined') return {};
  const key = `komanavi_club_extras_v1_${universityName}`;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, ClubExtrasData>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveClubExtrasMap(universityName: string, map: Record<string, ClubExtrasData>): void {
  if (typeof window === 'undefined') return;
  const key = `komanavi_club_extras_v1_${universityName}`;
  try {
    window.localStorage.setItem(key, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export function mergeClubExtras(room: CampusGroupRoom, extras?: ClubExtrasData | null): CampusGroupRoom {
  const defaultEstablished = (() => {
    const d = room.createdAt ? new Date(room.createdAt) : new Date();
    if (Number.isNaN(d.getTime())) return '2026年 開設';
    return `${d.getFullYear()}年${d.getMonth() + 1}月 開設`;
  })();
  const removed = new Set(extras?.removedMemberNames ?? []);
  const baseMembers: ClubMemberProfile[] =
    extras?.members ??
    room.members ??
    room.memberNames
      .filter((n) => !removed.has(n))
      .map((n, idx) => ({
        id: `mem_${idx}_${n}`,
        name: n.replace(/（.*$/, '').trim() || n,
        campusMeta: n.includes('（') ? n.replace(/^.*?（/, '').replace(/）$/, '') : '在学生',
        role: (idx === 0 || n.startsWith(room.hostName) ? 'manager' : 'member') as ClubMemberRole,
        verifiedLabel: '在学メール認証済',
        joinedAt: (room.createdAt || new Date().toISOString()).slice(0, 10),
      }));

  const mergedMessages = [
    ...room.messages,
    ...(extras?.extraMessages ?? []).filter((m) => !room.messages.some((orig) => orig.id === m.id)),
  ];

  const baseMemberNames = extras?.members
    ? extras.members.map((m) => (m.campusMeta ? `${m.name}（${m.campusMeta}）` : m.name))
    : room.memberNames.filter((n) => !removed.has(n));
  const authoritativeNames = room.hasAuthoritativeMembership
    ? room.memberNames.map((name) => name.trim()).filter(Boolean)
    : null;
  const authoritativeMembers: ClubMemberProfile[] | null = room.hasAuthoritativeMembership
    ? (() => {
        const roomMembers = room.members ?? [];
        if (roomMembers.length > 0) {
          return roomMembers.map((rm) => {
            const cleanName = rm.name.replace(/（.*$/, '').trim() || rm.name;
            const detail =
              baseMembers.find((member) => member.id === rm.id) ??
              baseMembers.find((member) => member.name.trim() === cleanName);
            return {
              id: rm.id,
              name: cleanName,
              doodleIdx: rm.doodleIdx ?? detail?.doodleIdx,
              avatarUrl: rm.avatarUrl ?? detail?.avatarUrl ?? null,
              campusMeta: rm.campusMeta || detail?.campusMeta || '在学生',
              intro: detail?.intro ?? rm.intro,
              preferredTime: detail?.preferredTime ?? rm.preferredTime,
              role: rm.role || detail?.role || (rm.id === room.hostUserId || cleanName === room.hostName ? 'manager' : 'member'),
              verifiedLabel: detail?.verifiedLabel ?? rm.verifiedLabel ?? '在学メール認証済',
              attributeSummary: detail?.attributeSummary ?? rm.attributeSummary,
              joinedAt: detail?.joinedAt || rm.joinedAt || (room.createdAt || new Date().toISOString()).slice(0, 10),
            };
          });
        }
        return (authoritativeNames ?? []).map((rawName, index) => {
          const name = rawName.replace(/（.*$/, '').trim() || rawName;
          const detail = baseMembers.find((member) => member.name.trim() === name);
          return {
            id: detail?.id || `remote_${room.id}_${index}_${encodeURIComponent(name)}`,
            name,
            doodleIdx: detail?.doodleIdx,
            avatarUrl: detail?.avatarUrl ?? null,
            campusMeta: detail?.campusMeta || '在学生',
            intro: detail?.intro,
            preferredTime: detail?.preferredTime,
            role: detail?.role || (name === room.hostName ? 'manager' : 'member'),
            verifiedLabel: detail?.verifiedLabel,
            attributeSummary: detail?.attributeSummary,
            joinedAt: detail?.joinedAt || (room.createdAt || new Date().toISOString()).slice(0, 10),
          };
        });
      })()
    : null;

  const mergedJoined = room.hasAuthoritativeMembership
    ? extras?.joinedOverride === false
      ? false
      : room.joined
    : extras?.joinedOverride !== undefined
      ? extras.joinedOverride
      : room.joined;

  return {
    ...room,
    archived: room.hasAuthoritativeMembership && room.archived
      ? true
      : extras?.archivedOverride !== undefined
        ? extras.archivedOverride
        : room.archived,
    joined: mergedJoined,
    title: extras?.titleOverride ?? room.title,
    description: extras?.descriptionOverride ?? room.description,
    campusSpot: extras?.campusSpotOverride ?? room.campusSpot,
    maxMembers: extras?.maxMembersOverride ?? room.maxMembers,
    isUnlimited: extras?.isUnlimitedOverride ?? room.isUnlimited,
    coverImageUrl: extras?.coverImageUrlOverride ?? room.coverImageUrl,
    memberNames: authoritativeNames ?? baseMemberNames,
    messages: mergedMessages,
    isPersistentClub: extras?.isPersistentClub ?? room.isPersistentClub ?? true,
    establishedLabel: extras?.establishedLabel ?? room.establishedLabel ?? defaultEstablished,
    targetConditionLabel:
      extras?.targetConditionLabel ??
      room.targetConditionLabel ??
      '全学部 · 3名以上交流歓迎',
    joinApprovalRequired: extras?.joinApprovalRequired ?? room.joinApprovalRequired ?? false,
    recruitmentClosed: extras?.recruitmentClosed ?? room.recruitmentClosed ?? false,
    circleBadge: extras?.circleBadge !== undefined ? extras.circleBadge : (room.circleBadge ?? null),
    interestCount: extras?.interestCount ?? room.interestCount ?? Math.max(2, room.memberNames.length),
    interestedByMe: extras?.interestedByMe ?? room.interestedByMe ?? false,
    aiSummaryHeadline:
      extras?.aiSummaryHeadline ?? room.aiSummaryHeadline ?? `${room.category}を中心にした学内グループです`,
    aiSummaryBody:
      extras?.aiSummaryBody ??
      room.aiSummaryBody ??
      `${room.description} メンバー同士で日程や突発集合を提案して活動できます。`,
    hostIntro:
      extras?.hostIntro ?? room.hostIntro ?? `${room.hostName}です！空きコマや放課後に気軽に集まれる場として運営しています。`,
    pinnedAnnouncement: extras?.pinnedAnnouncement !== undefined ? extras.pinnedAnnouncement : (room.pinnedAnnouncement ?? null),
    pinnedMessageId: extras?.pinnedMessageId !== undefined ? extras.pinnedMessageId : (room.pinnedMessageId ?? null),
    members: authoritativeMembers ?? baseMembers,
    pendingRequests: extras?.pendingRequests ?? room.pendingRequests ?? [],
    schedules: extras?.schedules ?? room.schedules ?? [],
    boardPosts: extras?.boardPosts ?? room.boardPosts ?? [],
    polls: extras?.polls ?? room.polls ?? [],
    myClubProfile: extras?.myClubProfile ?? room.myClubProfile,
  };
}

function normalizeSlotToken(raw: string): string {
  return (raw || '')
    .replace(/曜日?/g, '')
    .replace(/\s+/g, '')
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
}

export function rankCampusGroupsForStudent(
  groups: CampusGroupRoom[],
  myFreeSlotLabels: string[] = [],
  myInterestTags: string[] = []
): RankedCampusGroup[] {
  const normalizedSlots = myFreeSlotLabels.map((s) => ({
    raw: s,
    norm: normalizeSlotToken(s),
    dayChar: normalizeSlotToken(s).slice(0, 1),
  }));

  return groups
    .map((group) => {
      const hay = normalizeSlotToken(`${group.title} ${group.scheduleLabel} ${group.description} ${group.category}`);
      const matchedFreeSlots: string[] = [];
      for (const slot of normalizedSlots) {
        if (!slot.norm) continue;
        if (hay.includes(slot.norm)) {
          matchedFreeSlots.push(slot.raw);
        } else if (slot.dayChar && /[月火水木金土]/.test(slot.dayChar) && hay.includes(slot.dayChar) && group.scheduleLabel.includes('限')) {
          // Soft day match if period wasn't exact
          if (matchedFreeSlots.length === 0 && hay.includes(slot.norm.slice(0, 2))) {
            matchedFreeSlots.push(slot.raw);
          }
        }
      }

      const fullRaw = `${group.title} ${group.description} ${group.category}`;
      const matchedTags = myInterestTags.filter((tag) => {
        const clean = tag.trim();
        if (clean.length < 2) return false;
        const parts = clean.split(/[・/\s]+/).filter((p) => p.length >= 2);
        return parts.some((p) => fullRaw.includes(p));
      });

      const score = matchedFreeSlots.length * 10 + matchedTags.length * 4 + (group.joined ? 2 : 0);
      return { group, matchedFreeSlots, matchedTags, score };
    })
    .sort((a, b) => b.score - a.score);
}

export function isDemoCampusGroupId(groupId: string): boolean {
  return DEMO_CAMPUS_GROUP_IDS.has(groupId) || groupId.startsWith('qa_pulse_');
}


// Keep stored categories intact when combining topics in the browse and compose views.
export function groupTopic(category: CampusGroupCategory): CampusGroupCategory {
  if (category === '空きコマ') return '交流';
  if (category === 'ゲーム・エンタメ' || category === '音楽・アート') return '趣味・サークル';
  return category;
}
export const GROUP_TOPICS = Array.from(new Set(CAMPUS_GROUP_CATEGORIES.map(groupTopic)));
export const GROUP_FILTERS = ['すべて', ...GROUP_TOPICS] as const;
export type GroupFilter = typeof GROUP_FILTERS[number];
