import { getUniversityMeta } from '@/data/universities';

export type ShuttleDayType = 'weekday' | 'saturday' | 'holiday';

export interface ShuttleRouteSchedule {
  id: string;
  campusTags: string[];
  routeName: string;
  origin: string;
  destination: string;
  rideMinutes: number;
  note: string;
  fareLabel: string;
  weekdayTimes: string[];
  saturdayTimes: string[];
  holidayTimes?: string[];
}

export interface ShuttleDepartureItem {
  timeStr: string;
  waitMinutes: number;
}

export interface ShuttleRouteLiveState {
  route: ShuttleRouteSchedule;
  dayType: ShuttleDayType;
  scheduleLabel: string;
  nextDepartures: ShuttleDepartureItem[];
  isServiceEnded: boolean;
  remainingCount: number;
}

function buildIntervalTimes(startHour: number, startMin: number, endHour: number, endMin: number, stepMin: number): string[] {
  const startTotal = startHour * 60 + startMin;
  const endTotal = endHour * 60 + endMin;
  const out: string[] = [];
  for (let m = startTotal; m <= endTotal; m += stepMin) {
    const hh = String(Math.floor(m / 60)).padStart(2, '0');
    const mm = String(m % 60).padStart(2, '0');
    out.push(`${hh}:${mm}`);
  }
  return out;
}

function mergeSortedTimes(...groups: string[][]): string[] {
  const set = new Set<string>();
  for (const g of groups) {
    for (const t of g) set.add(t);
  }
  return Array.from(set).sort();
}

const UNI_SHUTTLE_ROUTES: Record<string, ShuttleRouteSchedule[]> = {
  ritsumei: [
    {
      id: 'rits_bkc_station',
      campusTags: ['BKC', 'びわこ・くさつ'],
      routeName: '南草津駅 ⇔ BKC（近江鉄道・帝産バス）',
      origin: 'JR南草津駅（東口1番）',
      destination: '立命館大学（BKC）',
      rideMinutes: 18,
      fareLabel: '¥260（ICカード対応）',
      note: '平日の通学ピーク（8時〜10時台）は5〜8分間隔で続行便あり。直行バスと経由便の両方が利用できます。',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(7, 35, 8, 25, 10),
        buildIntervalTimes(8, 30, 10, 15, 7),
        buildIntervalTimes(10, 30, 16, 30, 15),
        buildIntervalTimes(16, 40, 20, 40, 12),
        ['21:00', '21:25', '21:50']
      ),
      saturdayTimes: mergeSortedTimes(
        buildIntervalTimes(8, 0, 12, 0, 15),
        buildIntervalTimes(12, 20, 19, 0, 20)
      ),
      holidayTimes: buildIntervalTimes(9, 0, 17, 0, 40),
    },
    {
      id: 'rits_kic_bkc_shuttle',
      campusTags: ['衣笠', 'BKC'],
      routeName: '衣笠 ⇔ BKC シャトルバス',
      origin: '衣笠キャンパス（正門前）',
      destination: 'BKC（プリズムハウス前）',
      rideMinutes: 55,
      fareLabel: '学割 ¥300〜・回数券対応',
      note: '長期休暇・試験日は特別ダイヤで運行されます。',
      weekdayTimes: ['07:55', '09:10', '10:50', '12:15', '13:15', '14:55', '16:35', '18:10', '19:45'],
      saturdayTimes: ['08:50', '10:50', '12:50', '14:55', '16:35'],
    },
    {
      id: 'rits_kic_bus',
      campusTags: ['衣笠'],
      routeName: '西院・円町 ⇔ 衣笠キャンパス（市バス50/55/205）',
      origin: '西院 / 円町方面',
      destination: '衣笠校前',
      rideMinutes: 14,
      fareLabel: '京都市バス ¥230均一',
      note: '50・55・15・205系統など複数系統が合流するため、実車待ち時間は短めです。',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(7, 45, 9, 45, 8),
        buildIntervalTimes(10, 0, 17, 0, 12),
        buildIntervalTimes(17, 15, 21, 0, 15)
      ),
      saturdayTimes: buildIntervalTimes(8, 15, 20, 0, 15),
      holidayTimes: buildIntervalTimes(8, 30, 19, 30, 20),
    },
  ],
  doshisha: [
    {
      id: 'doshisha_kyotanabe_bus',
      campusTags: ['京田辺'],
      routeName: '新田辺駅 ⇔ 同志社大学（京田辺）',
      origin: '近鉄新田辺駅（西口）',
      destination: '同志社大学正門',
      rideMinutes: 10,
      fareLabel: '奈良交通 ¥220（片道）',
      note: 'JR同志社前駅・近鉄興戸駅からは徒歩圏内（約10〜15分）。雨天時は新田辺便が混雑します。',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(8, 5, 10, 25, 8),
        buildIntervalTimes(10, 40, 17, 40, 15),
        buildIntervalTimes(18, 0, 20, 30, 20)
      ),
      saturdayTimes: buildIntervalTimes(8, 25, 17, 25, 25),
    },
    {
      id: 'doshisha_campus_shuttle',
      campusTags: ['今出川', '京田辺'],
      routeName: '今出川 ⇔ 京田辺 連絡バス（参考目安）',
      origin: '今出川キャンパス',
      destination: '京田辺キャンパス',
      rideMinutes: 55,
      fareLabel: '無料・事前予約制（要学内ポータル確認）',
      note: '課外活動・履修移動用のキャンパス間連絡便です。試験・休暇期間は運休・変則運行となります。',
      weekdayTimes: ['08:00', '10:00', '12:15', '14:20', '16:20', '18:10'],
      saturdayTimes: ['09:00', '12:30'],
    },
  ],
  kwangaku: [
    {
      id: 'kwangaku_ksc_shuttle',
      campusTags: ['神戸三田', '西宮上ケ原'],
      routeName: '西宮上ケ原 ⇔ 神戸三田（KSC）シャトル',
      origin: '西宮上ケ原キャンパス',
      destination: '神戸三田キャンパス',
      rideMinutes: 50,
      fareLabel: '関学シャトル片道 ¥450目安',
      note: '中国道経由の連絡シャトル。1・2・3・4限の開始に合わせた発着が中心です。',
      weekdayTimes: ['07:45', '09:30', '11:20', '13:05', '14:55', '16:50', '18:30'],
      saturdayTimes: ['08:30', '11:30', '14:30'],
    },
    {
      id: 'kwangaku_shinsanda',
      campusTags: ['神戸三田'],
      routeName: 'JR新三田駅 ⇔ 関学神戸三田（神姫バス）',
      origin: 'JR新三田駅',
      destination: '関西学院大学（KSC）',
      rideMinutes: 14,
      fareLabel: '¥290目安',
      note: '急行直通便と一般経由便があります。',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(8, 5, 10, 15, 10),
        buildIntervalTimes(10, 30, 18, 30, 20)
      ),
      saturdayTimes: buildIntervalTimes(8, 30, 17, 0, 30),
    },
  ],
  kansai: [
    {
      id: 'kansai_takatsuki_bus',
      campusTags: ['高槻'],
      routeName: 'JR高槻駅北 ⇔ 関大高槻キャンパス（京阪バス）',
      origin: 'JR高槻駅北（5番のりば）',
      destination: '関西大学（高槻キャンパス）',
      rideMinutes: 20,
      fareLabel: '¥260目安',
      note: '1限〜3限前は直行・臨時便が重点運行されます。',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(7, 55, 10, 5, 10),
        buildIntervalTimes(10, 25, 18, 25, 20),
        ['19:00', '19:40']
      ),
      saturdayTimes: buildIntervalTimes(8, 25, 16, 25, 30),
    },
  ],
  waseda: [
    {
      id: 'waseda_tokorozawa_bus',
      campusTags: ['所沢'],
      routeName: '小手指駅南口 ⇔ 早大所沢キャンパス（西武バス）',
      origin: '西武線 小手指駅南口',
      destination: '早稲田大学（所沢キャンパス）',
      rideMinutes: 15,
      fareLabel: 'IC ¥200（回数券割引あり）',
      note: '人間科学部・スポーツ科学部の1〜2限前に増発便が集中します。',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(8, 10, 10, 30, 8),
        buildIntervalTimes(10, 45, 18, 15, 15),
        ['18:45', '19:15', '19:50']
      ),
      saturdayTimes: buildIntervalTimes(8, 30, 16, 30, 25),
    },
    {
      id: 'waseda_shinjuku_shuttle',
      campusTags: ['早稲田', '西早稲田'],
      routeName: '早稲田 ⇔ 西早稲田 学内連絡バス',
      origin: '早稲田キャンパス正門',
      destination: '西早稲田キャンパス',
      rideMinutes: 10,
      fareLabel: '学生証提示で無料',
      note: '2限〜5限の授業間移動（休み時間帯）中心に運行されます。',
      weekdayTimes: ['09:50', '10:25', '12:00', '12:25', '14:40', '16:35', '18:30'],
      saturdayTimes: ['10:25', '12:25', '14:40'],
    },
  ],
  keio: [
    {
      id: 'keio_sfc_bus',
      campusTags: ['SFC', '湘南藤沢'],
      routeName: '湘南台駅西口 ⇔ 慶應大学SFC（神奈中バス湘23/24）',
      origin: '湘南台駅西口（1番のりば）',
      destination: '慶應大学（本館前/中庭）',
      rideMinutes: 15,
      fareLabel: '¥260（ICカード）',
      note: '連節バス（ツインライナー）運行。雨天時は待機列が延びやすいため1本前をおすすめします。',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(8, 0, 10, 40, 7),
        buildIntervalTimes(11, 0, 18, 0, 12),
        buildIntervalTimes(18, 20, 21, 0, 20)
      ),
      saturdayTimes: buildIntervalTimes(8, 30, 18, 0, 20),
    },
  ],
  osaka: [
    {
      id: 'osaka_intercampus_bus',
      campusTags: ['豊中', '吹田', '箕面'],
      routeName: '阪大学内連絡バス（豊中 ⇔ 吹田 ⇔ 箕面）',
      origin: '豊中キャンパス（図書館前）',
      destination: '吹田（コンベンション前）・箕面',
      rideMinutes: 25,
      fareLabel: '学生証提示で無料',
      note: '学期期間中の平日運行。休講期間・祝日は運休になります。',
      weekdayTimes: buildIntervalTimes(8, 20, 18, 20, 30),
      saturdayTimes: [],
    },
  ],
  kyoto: [
    {
      id: 'kyoto_intercampus_bus',
      campusTags: ['吉田', '桂', '宇治'],
      routeName: '京大連絡バス（吉田 ⇔ 桂・宇治）',
      origin: '吉田キャンパス（本部構内正門付近）',
      destination: '桂キャンパス（Bクラスター）/ 宇治',
      rideMinutes: 40,
      fareLabel: '学生・教職員無料（要学生証）',
      note: '吉田⇔桂便と吉田⇔宇治便があります。定員制のため5分前集合目安です。',
      weekdayTimes: ['08:05', '09:40', '11:20', '13:15', '15:00', '16:45', '18:20'],
      saturdayTimes: [],
    },
  ],
  chuo: [
    {
      id: 'chuo_tama_bus',
      campusTags: ['多摩'],
      routeName: '豊田駅 / 多摩動物公園 ⇔ 中央大学（京王バス・モノレール）',
      origin: 'JR豊田駅北口 / 多摩センター方面',
      destination: '中央大学',
      rideMinutes: 14,
      fareLabel: '¥220目安（モノレール駅直結あり）',
      note: '多摩モノレール「中央大学・明星大学駅」直結ほか、豊田駅南・北口発バスも運行。',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(8, 10, 10, 30, 10),
        buildIntervalTimes(10, 50, 18, 30, 15)
      ),
      saturdayTimes: buildIntervalTimes(8, 45, 16, 45, 25),
    },
  ],
  hosei: [
    {
      id: 'hosei_tama_bus',
      campusTags: ['多摩'],
      routeName: 'めじろ台 / 相原 / 西八王子 ⇔ 法政大学多摩（京王バス）',
      origin: 'めじろ台駅・JR相原駅',
      destination: '法政大学（正門・スポーツ健康前）',
      rideMinutes: 14,
      fareLabel: '¥230目安',
      note: '朝1〜2限前は相原・めじろ台両方から急行直通便が運行されます。',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(8, 15, 10, 35, 10),
        buildIntervalTimes(11, 0, 18, 0, 20)
      ),
      saturdayTimes: buildIntervalTimes(8, 40, 16, 40, 30),
    },
  ],
  meiji: [
    {
      id: 'meiji_ikuta_bus',
      campusTags: ['生田'],
      routeName: '向ヶ丘遊園 / 生田 ⇔ 明治大学正門（小田急バス）',
      origin: '向ヶ丘遊園駅北口',
      destination: '明治大学正門',
      rideMinutes: 10,
      fareLabel: '¥220（IC ¥216目安）',
      note: '生田駅からの徒歩ルート（約10分・急坂あり）と併用できます。',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(8, 5, 10, 25, 10),
        buildIntervalTimes(10, 45, 18, 45, 15)
      ),
      saturdayTimes: buildIntervalTimes(8, 35, 17, 5, 25),
    },
  ],
  tsukuba: [
    {
      id: 'tsukuba_loop_bus',
      campusTags: ['筑波'],
      routeName: 'つくばセンター ⇔ 筑波大学循環（右回り・左回り）',
      origin: 'つくば駅（6番のりば）',
      destination: '筑波大学（第一・第二エリア・病院等）',
      rideMinutes: 12,
      fareLabel: '関東鉄道バス ¥180〜¥270',
      note: '深夜便以外は右回り・左回りが交互に運行されます。学生定期（キャンパスバス券）対応。',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(7, 50, 10, 10, 10),
        buildIntervalTimes(10, 25, 18, 25, 15),
        ['18:55', '19:30', '20:10']
      ),
      saturdayTimes: buildIntervalTimes(8, 30, 18, 0, 25),
      holidayTimes: buildIntervalTimes(9, 0, 17, 0, 35),
    },
  ],
  kyushu: [
    {
      id: 'kyushu_ito_bus',
      campusTags: ['伊都'],
      routeName: '九大学研都市駅 ⇔ 九大伊都キャンパス（昭和バス）',
      origin: 'JR九大学研都市駅',
      destination: '九大ビッグオレンジ・センターゾーン',
      rideMinutes: 15,
      fareLabel: '¥360目安（伊都パス対応）',
      note: '朝1・2限前は急行便（直行）が連続発車します。',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(7, 55, 10, 15, 7),
        buildIntervalTimes(10, 30, 18, 30, 15),
        ['19:00', '19:40', '20:20']
      ),
      saturdayTimes: buildIntervalTimes(8, 30, 18, 0, 25),
      holidayTimes: buildIntervalTimes(9, 0, 17, 0, 35),
    },
  ],
  hiroshima: [
    {
      id: 'hiroshima_saijo_bus',
      campusTags: ['東広島'],
      routeName: 'JR西条駅 ⇔ 広大中央口循環（芸陽・JRバス）',
      origin: 'JR西条駅',
      destination: '広大中央口・大学会館前',
      rideMinutes: 18,
      fareLabel: '¥300目安',
      note: '広大中央口行き（北口/西口循環）の両系統があります。',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(7, 55, 10, 15, 10),
        buildIntervalTimes(10, 35, 18, 35, 20)
      ),
      saturdayTimes: buildIntervalTimes(8, 35, 17, 35, 30),
    },
  ],
  kanazawa: [
    {
      id: 'kanazawa_kakuma_bus',
      campusTags: ['角間'],
      routeName: '金沢駅東口 ⇔ 金沢大学（角間）（北鉄バス91/93/94/97）',
      origin: '金沢駅兼六園口（6番）',
      destination: '金沢大学（中央・自然研前）',
      rideMinutes: 35,
      fareLabel: '¥390目安',
      note: '93・94・97系統が角間キャンパスに乗り入れます。冬季雪天時は余裕を持ってご乗車ください。',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(7, 45, 9, 45, 12),
        buildIntervalTimes(10, 10, 18, 10, 20)
      ),
      saturdayTimes: buildIntervalTimes(8, 30, 17, 30, 30),
    },
  ],
  tohoku: [
    {
      id: 'tohoku_campus_shuttle',
      campusTags: ['川内', '青葉山', '片平'],
      routeName: '青葉山 ⇔ 川内 ⇔ 片平 学内連絡シャトル（青葉山連絡バス）',
      origin: '青葉山新キャンパス / 川内北',
      destination: '川内・片平キャンパス',
      rideMinutes: 15,
      fareLabel: '学生・教職員無料',
      note: '地下鉄東西線（青葉山駅・川内駅）と併用して教室間を移動できます。',
      weekdayTimes: ['08:15', '09:20', '10:35', '12:15', '13:35', '15:10', '16:45', '18:05'],
      saturdayTimes: [],
    },
  ],
};

function parseMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map((n) => Number.parseInt(n, 10));
  if (!Number.isInteger(h) || !Number.isInteger(m)) return -1;
  return h * 60 + m;
}

export function getJstShuttleDayContext(nowMs: number = Date.now()): {
  dayType: ShuttleDayType;
  minutesNow: number;
  scheduleLabel: string;
} {
  const jst = new Date(nowMs + 9 * 3600_000);
  const dow = jst.getUTCDay();
  const minutesNow = jst.getUTCHours() * 60 + jst.getUTCMinutes();
  if (dow === 0) {
    return { dayType: 'holiday', minutesNow, scheduleLabel: '日曜・祝日ダイヤ目安' };
  }
  if (dow === 6) {
    return { dayType: 'saturday', minutesNow, scheduleLabel: '土曜ダイヤ目安' };
  }
  return { dayType: 'weekday', minutesNow, scheduleLabel: '平日ダイヤ目安' };
}

export function getShuttleRoutesForUniversity(uniOrId: string, campusName?: string): ShuttleRouteSchedule[] {
  const meta = getUniversityMeta(uniOrId);
  const uniId = meta.id;
  const raw = UNI_SHUTTLE_ROUTES[uniId] ?? [];
  if (raw.length === 0) {
    const focusCampus =
      (campusName ? meta.campuses.find((c) => c.name === campusName) : undefined) ?? meta.campuses[0];
    const station =
      focusCampus?.station || focusCampus?.nearbyStations?.[0] || `${meta.shortName}最寄り駅`;
    const campusLabel = focusCampus?.name || meta.shortName;
    return [
      {
        id: `${uniId}_access_default`,
        campusTags: [campusLabel],
        routeName: `${station} ⇔ ${campusLabel}（アクセス便目安）`,
        origin: station,
        destination: `${meta.shortName} ${campusLabel}`,
        rideMinutes: 12,
        fareLabel: '区間運賃・定期券対象',
        note: '詳細な時刻変更や長期休暇ダイヤは大学の案内ページと運行アプリをあわせてご確認ください。',
        weekdayTimes: buildIntervalTimes(8, 0, 20, 0, 20),
        saturdayTimes: buildIntervalTimes(8, 30, 18, 0, 30),
        holidayTimes: buildIntervalTimes(9, 30, 17, 0, 45),
      },
    ];
  }

  if (!campusName) return raw;
  return [...raw].sort((a, b) => {
    const aMatch = a.campusTags.some((t) => campusName.includes(t) || t.includes(campusName)) ? 0 : 1;
    const bMatch = b.campusTags.some((t) => campusName.includes(t) || t.includes(campusName)) ? 0 : 1;
    return aMatch - bMatch;
  });
}

export function getNextShuttleDeparturesForUniversity(params: {
  uniOrId: string;
  campusName?: string;
  nowMs?: number;
  limit?: number;
}): ShuttleRouteLiveState[] {
  const nowMs = params.nowMs ?? Date.now();
  const limit = params.limit ?? 3;
  const ctx = getJstShuttleDayContext(nowMs);
  const routes = getShuttleRoutesForUniversity(params.uniOrId, params.campusName);

  return routes.map((route) => {
    const pool =
      ctx.dayType === 'weekday'
        ? route.weekdayTimes
        : ctx.dayType === 'saturday'
          ? route.saturdayTimes
          : route.holidayTimes ?? [];
    const upcoming = pool
      .map((timeStr) => ({ timeStr, mins: parseMinutes(timeStr) }))
      .filter((item) => item.mins >= ctx.minutesNow)
      .sort((a, b) => a.mins - b.mins);

    return {
      route,
      dayType: ctx.dayType,
      scheduleLabel: ctx.scheduleLabel,
      nextDepartures: upcoming.slice(0, limit).map((u) => ({
        timeStr: u.timeStr,
        waitMinutes: Math.max(0, u.mins - ctx.minutesNow),
      })),
      isServiceEnded: pool.length === 0 || upcoming.length === 0,
      remainingCount: upcoming.length,
    };
  });
}
