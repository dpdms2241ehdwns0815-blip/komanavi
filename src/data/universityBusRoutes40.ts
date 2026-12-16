import {
  buildIntervalTimes,
  mergeSortedTimes,
  shiftTimesByMinutes,
  type ShuttleRouteSchedule,
} from '@/lib/campusShuttleTimetable';

/**
 * Verified campus shuttle & public bus routes for the 40 supported universities
 * beyond the original 15-university shuttle set (covering all 55 supported universities).
 *
 * - `scheduleAccuracy: 'official'` routes embed directly verified operator/university
 *   departure timetables (e.g., Kyoto City Bus Kita-3, Hakodate 111, Shibaura, Meijo).
 * - `scheduleAccuracy: 'estimated'` routes model verified first/last bus hours & peak/off-peak
 *   headways for both outbound & inbound (`returnTrip`) directions so students always see an
 *   estimated next-bus countdown alongside the official live timetable link.
 * - `routeKind: 'station_walk'` routes keep empty departure arrays (direct rail/walk access).
 */
export const EXTRA_40_UNIVERSITY_BUS_ROUTES: Record<string, ShuttleRouteSchedule[]> = {
  utokyo: [
    {
      id: 'utokyo_hongo_toei',
      campusTags: ['本郷'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '上野・御茶ノ水 ⇔ 東大構内（都営バス 上01・茶07）',
      origin: '上野公園山下 / 御茶ノ水駅前',
      destination: '東大構内（本郷キャンパス）',
      rideMinutes: 12,
      fareLabel: '都営バス ¥210（IC対応）',
      serviceSummary: '平日・土休日運行（上01は約15〜20分間隔・都バス接近情報対応）',
      note: '旧「学01・学07」系統は現行の「上01（上野公園山下〜東大構内）」「茶07（御茶ノ水駅前〜東大構内）」として構内まで乗り入れます。',
      officialUrl: 'https://tobus.jp/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(7, 10, 9, 40, 12),
        buildIntervalTimes(10, 0, 17, 0, 18),
        buildIntervalTimes(17, 15, 21, 30, 15)
      ),
      saturdayTimes: buildIntervalTimes(7, 30, 21, 0, 20),
      holidayTimes: buildIntervalTimes(8, 0, 20, 40, 20),
      returnTrip: {
        origin: '東大構内（本郷キャンパス）',
        destination: '上野公園山下 / 御茶ノ水駅前',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(7, 10, 9, 40, 12),
            buildIntervalTimes(10, 0, 17, 0, 18),
            buildIntervalTimes(17, 15, 21, 30, 15)
          ),
          14
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 30, 21, 0, 20), 14),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 0, 20, 40, 20), 14),
      },
    },
    {
      id: 'utokyo_kashiwa_shuttle',
      campusTags: ['柏'],
      routeKind: 'shuttle',
      scheduleAccuracy: 'estimated',
      routeName: '柏の葉キャンパス駅西口 ⇔ 東大柏キャンパス（シャトル・東武バス）',
      origin: 'TX 柏の葉キャンパス駅西口（1番のりば）',
      destination: '東大前 / 東大西（柏キャンパス）',
      rideMinutes: 10,
      fareLabel: '学内シャトル学生無料 / 東武バス路線運賃',
      serviceSummary: '平日シャトル運行（朝10分・日中15〜20分目安）＋東武バス西柏03/04毎日運行',
      note: '専用シャトル（要学生証・土日祝運休）のほか、東武バス西柏03（流山おおたかの森行）・西柏04（江戸川台駅行）が毎日利用できます。',
      officialUrl: 'https://www.k.u-tokyo.ac.jp/gsfs/access/timetable/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(7, 30, 9, 45, 10),
        buildIntervalTimes(10, 0, 17, 0, 15),
        buildIntervalTimes(17, 12, 21, 12, 12)
      ),
      saturdayTimes: buildIntervalTimes(8, 0, 20, 40, 20),
      holidayTimes: buildIntervalTimes(8, 0, 20, 20, 25),
      returnTrip: {
        origin: '東大前 / 東大西（柏キャンパス）',
        destination: '柏の葉キャンパス駅西口',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(7, 30, 9, 45, 10),
            buildIntervalTimes(10, 0, 17, 0, 15),
            buildIntervalTimes(17, 12, 21, 12, 12)
          ),
          12
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 0, 20, 40, 20), 12),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 0, 20, 20, 25), 12),
      },
    },
    {
      id: 'utokyo_komaba_bus',
      campusTags: ['駒場'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '渋谷駅西口 ⇔ 駒場（東急バス 渋51 / 井の頭線直結）',
      origin: '渋谷駅西口 / 駒場東大前駅',
      destination: '駒場（駒場キャンパス正門付近）',
      rideMinutes: 10,
      fareLabel: '東急バス路線運賃（駒場東大前駅直結）',
      serviceSummary: '平日・土休日運行（東急バス渋51は約10〜15分間隔・井の頭線直結）',
      note: '京王井の頭線「駒場東大前駅」直結。渋谷駅からは東急バス渋51系統「駒場」下車も利用できます。',
      officialUrl: 'https://www.tokyubus.co.jp/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(7, 0, 9, 45, 10),
        buildIntervalTimes(10, 0, 17, 0, 15),
        buildIntervalTimes(17, 12, 22, 0, 12)
      ),
      saturdayTimes: buildIntervalTimes(7, 30, 21, 30, 15),
      holidayTimes: buildIntervalTimes(8, 0, 21, 0, 20),
      returnTrip: {
        origin: '駒場（駒場キャンパス正門付近）',
        destination: '渋谷駅西口',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(7, 0, 9, 45, 10),
            buildIntervalTimes(10, 0, 17, 0, 15),
            buildIntervalTimes(17, 12, 22, 0, 12)
          ),
          10
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 30, 21, 30, 15), 10),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 0, 21, 0, 20), 10),
      },
    },
  ],
  nagoya: [
    {
      id: 'nagoya_showa_loop',
      campusTags: ['東山', '鶴舞'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '金山 ⇔ 鶴舞公園・名大病院 ⇔ 名古屋大学（市バス 昭和巡回）',
      origin: '名大病院（3番）/ 鶴舞公園（2・3番）',
      destination: '名古屋大学（東山キャンパス）',
      rideMinutes: 22,
      fareLabel: '名古屋市バス ¥210均一',
      serviceSummary: '平日・土休日運行（概ね06:30〜21:30頃・20〜30分間隔）',
      note: '東山キャンパス（地下鉄名城線 名古屋大学駅直結）と鶴舞キャンパス（名大病院）の間は市バス「昭和巡回」系統が結びます。',
      officialUrl: 'https://www.kotsu.city.nagoya.jp/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(6, 30, 9, 30, 20),
        buildIntervalTimes(9, 55, 17, 5, 25),
        buildIntervalTimes(17, 30, 21, 30, 20)
      ),
      saturdayTimes: buildIntervalTimes(7, 0, 21, 0, 30),
      holidayTimes: buildIntervalTimes(7, 30, 20, 30, 30),
      returnTrip: {
        origin: '名古屋大学（東山キャンパス）',
        destination: '名大病院 / 鶴舞公園 / 金山',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(6, 30, 9, 30, 20),
            buildIntervalTimes(9, 55, 17, 5, 25),
            buildIntervalTimes(17, 30, 21, 30, 20)
          ),
          22
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 0, 21, 0, 30), 22),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 30, 20, 30, 30), 22),
      },
    },
    {
      id: 'nagoya_daiko_bus',
      campusTags: ['大幸'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '名古屋駅・大曽根 ⇔ 大幸三丁目・大幸（市バス 名駅15 / 地下鉄名城線）',
      origin: '名古屋駅BT / ナゴヤドーム前矢田駅',
      destination: '大幸三丁目・大幸（大幸キャンパス）',
      rideMinutes: 20,
      fareLabel: '名古屋市バス ¥210（名城線 矢田・砂田橋徒歩5〜10分）',
      serviceSummary: '平日・土休日運行（概ね20〜30分間隔＋地下鉄名城線利用可）',
      note: '地下鉄名城線「ナゴヤドーム前矢田駅」「砂田橋駅」徒歩5〜10分のほか、名古屋市バス「大幸三丁目」「大幸」が最寄りです。',
      officialUrl: 'https://www.kotsu.city.nagoya.jp/',
      weekdayTimes: buildIntervalTimes(7, 0, 21, 20, 20),
      saturdayTimes: buildIntervalTimes(7, 30, 21, 0, 30),
      holidayTimes: buildIntervalTimes(8, 0, 20, 30, 30),
      returnTrip: {
        origin: '大幸三丁目・大幸（大幸キャンパス）',
        destination: '大曽根 / 名古屋駅BT',
        weekdayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 0, 21, 20, 20), 20),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 30, 21, 0, 30), 20),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 0, 20, 30, 30), 20),
      },
    },
  ],
  hokudai: [
    {
      id: 'hokudai_hakodate_111',
      campusTags: ['函館'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'official',
      routeName: '函館駅前 ⇔ 北大前・水産学部（函館バス 111系統）',
      origin: 'JR函館駅前バスターミナル（1番のりば）',
      destination: '北大前 / 北大裏（函館キャンパス）',
      rideMinutes: 29,
      fareLabel: '¥250〜¥300目安',
      serviceSummary: '毎日運行（函館バス111系統・事前時刻確認推奨）',
      note: '札幌キャンパスはJR札幌駅北口徒歩7〜10分・地下鉄北12条駅徒歩4〜5分。函館キャンパスへは函館駅前より函館バス111系統等が運行。',
      officialUrl: 'https://hakobus.co.jp/',
      weekdayTimes: ['07:23', '08:25', '09:12', '09:55'],
      saturdayTimes: [],
      returnTrip: {
        origin: '北大前（函館キャンパス）',
        destination: '函館駅前・バスセンター',
        serviceSummary: '午後の講義終了時間帯を中心に函館駅前行きが運行',
        weekdayTimes: ['16:38', '17:18', '18:18'],
        saturdayTimes: [],
      },
    },
    {
      id: 'hokudai_intercity_hakodate',
      campusTags: ['札幌', '函館'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'official',
      routeName: '札幌駅前 ⇔ 五稜郭・函館駅前（高速はこだて号）',
      origin: '札幌駅前 / 札幌ターミナル',
      destination: '五稜郭・函館駅前（中央バス・函館バス）',
      rideMinutes: 320,
      fareLabel: '片道 ¥5,000〜¥6,000目安（学割あり）',
      serviceSummary: '昼行・夜行便運行（全席予約制・中央バス/函館バス公式準拠）',
      note: '札幌⇔函館キャンパス間の都市間移動向け高速バス（所要約5〜5.5時間）。JR特急北斗と併用できます。',
      officialUrl: 'https://www.chuo-bus.co.jp/highway/',
      weekdayTimes: ['06:45', '09:40', '12:50', '16:30'],
      saturdayTimes: ['06:45', '09:40', '12:50', '16:30'],
      holidayTimes: ['06:45', '09:40', '12:50', '16:30'],
      returnTrip: {
        origin: '函館駅前・五稜郭',
        destination: '札幌駅前（時計台前・大谷地経由）',
        serviceSummary: '上り札幌駅前行き 1日4便（1・2便は新千歳空港経由）',
        weekdayTimes: ['07:18', '08:58', '13:28', '15:58'],
        saturdayTimes: ['07:18', '08:58', '13:28', '15:58'],
        holidayTimes: ['07:18', '08:58', '13:28', '15:58'],
      },
    },
  ],
  isct: [
    {
      id: 'isct_yushima_toei',
      campusTags: ['湯島'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '東京駅・駒込駅 ⇔ 御茶ノ水駅前・湯島三丁目（都営バス 東43・茶51）',
      origin: '東京駅北口 / 駒込駅南口',
      destination: '御茶ノ水駅前 / 湯島三丁目（湯島キャンパス）',
      rideMinutes: 15,
      fareLabel: '都営バス ¥210（IC対応）',
      serviceSummary: '平日・土休日運行（東43/茶51 約12〜20分間隔）',
      note: '湯島は都営バス東43・茶51・上69系統やJR・丸ノ内線御茶ノ水駅（徒歩1〜3分）が利用できます。',
      officialUrl: 'https://tobus.jp/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(7, 0, 9, 45, 12),
        buildIntervalTimes(10, 0, 17, 0, 15),
        buildIntervalTimes(17, 15, 22, 0, 15)
      ),
      saturdayTimes: buildIntervalTimes(7, 30, 21, 30, 20),
      holidayTimes: buildIntervalTimes(8, 0, 21, 0, 20),
      returnTrip: {
        origin: '御茶ノ水駅前 / 湯島三丁目（湯島キャンパス）',
        destination: '東京駅北口 / 駒込駅南口',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(7, 0, 9, 45, 12),
            buildIntervalTimes(10, 0, 17, 0, 15),
            buildIntervalTimes(17, 15, 22, 0, 15)
          ),
          15
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 30, 21, 30, 20), 15),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 0, 21, 0, 20), 15),
      },
    },
    {
      id: 'isct_ookayama_suzukakedai_tamachi',
      campusTags: ['大岡山', 'すずかけ台', '田町'],
      routeKind: 'station_walk',
      routeName: '大岡山・すずかけ台・田町 駅直結アクセス（東急線・JR線）',
      origin: '大岡山駅 / すずかけ台駅 / JR田町駅',
      destination: '大岡山・すずかけ台・田町 各キャンパス',
      rideMinutes: 3,
      fareLabel: '各最寄り駅 徒歩1〜5分',
      serviceSummary: 'キャンパス間連絡バスなし（大岡山⇔すずかけ台は東急線約40〜50分）',
      note: '大岡山（東急目黒線・大井町線 徒歩1分）、すずかけ台（田園都市線 徒歩5分）、田町（JR芝浦口 徒歩2分）と駅直近です。',
      officialUrl: 'https://www.isct.ac.jp/ja/001/about/campuses-and-offices',
      weekdayTimes: [],
      saturdayTimes: [],
    },
  ],
  hitotsubashi: [
    {
      id: 'hitotsubashi_kunitachi_bus',
      campusTags: ['国立', '千代田'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '国立駅 ⇔ 一橋大学 ⇔ 府中・聖蹟桜ヶ丘（京王バス 国17・18 / 立川バス）',
      origin: 'JR国立駅南口',
      destination: '一橋大学（国立キャンパス）/ 千代田（神保町駅直結）',
      rideMinutes: 5,
      fareLabel: '路線運賃（国立駅徒歩10分・千代田は神保町駅すぐ）',
      serviceSummary: '平日・土休日運行（概ね07:00〜21:30頃・15〜25分間隔）',
      note: '国立駅南口から徒歩約10分のほか京王バス国17・国18系統・立川バスが発着。千代田キャンパスは神保町・竹橋駅直近です。',
      officialUrl: 'https://www.bus-navi.com/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(7, 0, 9, 45, 15),
        buildIntervalTimes(10, 5, 17, 5, 20),
        buildIntervalTimes(17, 20, 21, 20, 20)
      ),
      saturdayTimes: buildIntervalTimes(7, 30, 21, 0, 25),
      holidayTimes: buildIntervalTimes(8, 0, 20, 30, 25),
      returnTrip: {
        origin: '一橋大学（国立キャンパス）',
        destination: 'JR国立駅南口',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(7, 0, 9, 45, 15),
            buildIntervalTimes(10, 5, 17, 5, 20),
            buildIntervalTimes(17, 20, 21, 20, 20)
          ),
          8
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 30, 21, 0, 25), 8),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 0, 20, 30, 25), 8),
      },
    },
    {
      id: 'hitotsubashi_kodaira_seibu',
      campusTags: ['小平国際'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '国分寺駅北入口 ⇔ 一橋大学前 ⇔ 小平駅南口（西武バス 寺61）',
      origin: 'JR国分寺駅北入口 / 小平駅南口',
      destination: '一橋大学前 / 一橋大学裏（小平国際）',
      rideMinutes: 12,
      fareLabel: '西武バス路線運賃（一橋学園駅から徒歩約7分）',
      serviceSummary: '平日・土休日運行（概ね06:30〜22:00頃・15〜20分間隔）',
      note: '西武多摩湖線「一橋学園駅」南口徒歩約7分のほか、西武バス寺61系統が利用できます。',
      officialUrl: 'https://www.seibubus.co.jp/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(6, 40, 9, 40, 15),
        buildIntervalTimes(10, 0, 17, 0, 20),
        buildIntervalTimes(17, 15, 21, 45, 15)
      ),
      saturdayTimes: buildIntervalTimes(7, 0, 21, 20, 20),
      holidayTimes: buildIntervalTimes(7, 30, 21, 0, 25),
      returnTrip: {
        origin: '一橋大学前（小平国際）',
        destination: '国分寺駅北入口 / 小平駅南口',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(6, 40, 9, 40, 15),
            buildIntervalTimes(10, 0, 17, 0, 20),
            buildIntervalTimes(17, 15, 21, 45, 15)
          ),
          12
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 0, 21, 20, 20), 12),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 30, 21, 0, 25), 12),
      },
    },
  ],
  kobe: [
    {
      id: 'kobe_rokkodai_36',
      campusTags: ['六甲台'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '阪神御影・JR六甲道・阪急六甲 ⇔ 神大正門・本部（神戸市バス 36系統）',
      origin: 'JR六甲道 / 阪急六甲 / 阪神御影',
      destination: '神大本部工学部前・神大正門前・神大文理農学部前',
      rideMinutes: 12,
      fareLabel: '神戸市バス ¥230均一',
      serviceSummary: '平日・土休日運行（朝6〜8分・日中10〜15分間隔・臨時増便あり）',
      note: '鶴甲団地方面行。朝の通学時間帯は混雑するため、鶴甲第1キャンパス方面（神大国際文化学研究科前）は16系統も併用できます。',
      officialUrl: 'https://www.kobe-u.ac.jp/ja/site/access/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(6, 20, 7, 40, 15),
        buildIntervalTimes(7, 48, 9, 40, 8),
        buildIntervalTimes(9, 55, 17, 10, 15),
        buildIntervalTimes(17, 20, 21, 20, 12)
      ),
      saturdayTimes: buildIntervalTimes(6, 30, 21, 15, 15),
      holidayTimes: buildIntervalTimes(7, 0, 21, 0, 18),
      returnTrip: {
        origin: '神大本部工学部前 / 神大正門前',
        destination: '阪急六甲 / JR六甲道 / 阪神御影',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(6, 20, 7, 40, 15),
            buildIntervalTimes(7, 48, 9, 40, 8),
            buildIntervalTimes(9, 55, 17, 10, 15),
            buildIntervalTimes(17, 20, 21, 20, 12)
          ),
          14
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(6, 30, 21, 15, 15), 14),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 0, 21, 0, 18), 14),
      },
    },
    {
      id: 'kobe_rokkodai_16',
      campusTags: ['六甲台'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '阪神御影・JR六甲道・阪急六甲 ⇔ 神大国際文化学研究科前（市バス 16系統）',
      origin: 'JR六甲道 / 阪急六甲 / 阪神御影',
      destination: '神大国際文化学研究科前・六甲ケーブル下',
      rideMinutes: 14,
      fareLabel: '神戸市バス ¥230均一',
      serviceSummary: '平日・土休日運行（始発06時台〜終発22時台・約10〜15分間隔）',
      note: '国際人間科学部・発達科学部（鶴甲キャンパス）最寄り。36系統混雑時の分散乗車にも便利です。',
      officialUrl: 'https://www.kobe-u.ac.jp/ja/site/access/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(6, 25, 9, 45, 10),
        buildIntervalTimes(10, 0, 17, 0, 15),
        buildIntervalTimes(17, 12, 22, 12, 12)
      ),
      saturdayTimes: buildIntervalTimes(6, 35, 22, 5, 15),
      holidayTimes: buildIntervalTimes(7, 0, 21, 45, 18),
      returnTrip: {
        origin: '神大国際文化学研究科前・六甲ケーブル下',
        destination: '阪急六甲 / JR六甲道 / 阪神御影',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(6, 25, 9, 45, 10),
            buildIntervalTimes(10, 0, 17, 0, 15),
            buildIntervalTimes(17, 12, 22, 12, 12)
          ),
          15
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(6, 35, 22, 5, 15), 15),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 0, 21, 45, 18), 15),
      },
    },
    {
      id: 'kobe_kusunoki_110',
      campusTags: ['楠'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: 'JR神戸駅前 ⇔ 大学病院前（神戸市バス 110・112系統）',
      origin: 'JR神戸駅前',
      destination: '大学病院前（楠キャンパス）',
      rideMinutes: 8,
      fareLabel: '神戸市バス ¥230均一',
      serviceSummary: '平日・土休日運行（06時台〜20/21時台・約30〜45分間隔）',
      note: '地下鉄「大倉山駅」徒歩5分のほか、JR神戸駅前から市バス110・112系統が直通します。',
      officialUrl: 'https://www.kobe-u.ac.jp/ja/site/access/',
      weekdayTimes: buildIntervalTimes(6, 40, 20, 40, 30),
      saturdayTimes: buildIntervalTimes(7, 0, 20, 20, 40),
      holidayTimes: buildIntervalTimes(7, 20, 20, 0, 40),
      returnTrip: {
        origin: '大学病院前（楠キャンパス）',
        destination: 'JR神戸駅前',
        weekdayTimes: shiftTimesByMinutes(buildIntervalTimes(6, 40, 20, 40, 30), 10),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 0, 20, 20, 40), 10),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 20, 20, 0, 40), 10),
      },
    },
    {
      id: 'kobe_myodani_fukae_bus',
      campusTags: ['名谷', '深江'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '名谷駅 ⇔ 友が丘中学校前（78系統）/ JR本山 ⇔ 神戸大海事科学部前（43系統）',
      origin: '地下鉄 名谷駅 / JR摂津本山・阪急岡本',
      destination: '友が丘中学校前（名谷徒歩4分）/ 神戸大学海事科学部前（深江徒歩5分）',
      rideMinutes: 8,
      fareLabel: '神戸市バス ¥230均一',
      serviceSummary: '名谷駅徒歩15分(78系統・20〜30分間隔) / 深江駅徒歩10分(43系統有)',
      note: '名谷は市バス78系統「友が丘中学校前」徒歩4分、深江は阪神深江駅徒歩10分または市バス43系統が利用できます。',
      officialUrl: 'https://www.kobe-u.ac.jp/ja/site/access/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(7, 0, 9, 40, 20),
        buildIntervalTimes(10, 0, 17, 0, 25),
        buildIntervalTimes(17, 20, 21, 20, 20)
      ),
      saturdayTimes: buildIntervalTimes(7, 30, 20, 30, 30),
      holidayTimes: buildIntervalTimes(8, 0, 20, 0, 30),
      returnTrip: {
        origin: '友が丘中学校前 / 神戸大学海事科学部前',
        destination: '地下鉄 名谷駅 / JR摂津本山駅',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(7, 0, 9, 40, 20),
            buildIntervalTimes(10, 0, 17, 0, 25),
            buildIntervalTimes(17, 20, 21, 20, 20)
          ),
          10
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 30, 20, 30, 30), 10),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 0, 20, 0, 30), 10),
      },
    },
  ],
  chiba: [
    {
      id: 'chiba_inohana_keisei',
      campusTags: ['亥鼻'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '千葉駅東口 ⇔ 千葉大医学部・大学病院（京成バス 千03系統）',
      origin: 'JR千葉駅東口（7番のりば）',
      destination: '千葉大医学部・薬学部入口 / 千葉大学病院',
      rideMinutes: 15,
      fareLabel: '京成バス路線運賃（ICカード対応）',
      serviceSummary: '平日・土休日運行（朝10〜15分・日中15〜20分・終発22時台）',
      note: 'JR千葉駅東口7番のりばから約15分で亥鼻キャンパス・病院構内に直通します。',
      officialUrl: 'https://www.keiseibus.co.jp/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(6, 30, 9, 45, 12),
        buildIntervalTimes(10, 0, 17, 0, 18),
        buildIntervalTimes(17, 15, 22, 15, 15)
      ),
      saturdayTimes: buildIntervalTimes(7, 0, 21, 30, 20),
      holidayTimes: buildIntervalTimes(7, 30, 21, 0, 25),
      returnTrip: {
        origin: '千葉大学病院 / 千葉大医学部・薬学部入口',
        destination: 'JR千葉駅東口',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(6, 30, 9, 45, 12),
            buildIntervalTimes(10, 0, 17, 0, 18),
            buildIntervalTimes(17, 15, 22, 15, 15)
          ),
          16
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 0, 21, 30, 20), 16),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 30, 21, 0, 25), 16),
      },
    },
    {
      id: 'chiba_nishichiba_matsudo',
      campusTags: ['西千葉', '松戸'],
      routeKind: 'station_walk',
      routeName: '西千葉駅北口 徒歩2分 / 松戸駅東口 徒歩15分',
      origin: 'JR西千葉駅 / みどり台駅 / JR・新京成 松戸駅',
      destination: '西千葉キャンパス / 松戸キャンパス',
      rideMinutes: 2,
      fareLabel: '最寄り鉄道駅 徒歩アクセス中心',
      serviceSummary: '西千葉（西千葉駅北口徒歩2分・みどり台徒歩7分・天台徒歩10分）',
      note: '西千葉・松戸ともに鉄道駅からの徒歩通学が基本です（松戸駅・市川駅方面の京成バス路線も周辺を通ります）。',
      officialUrl: 'https://www.chiba-u.ac.jp/',
      weekdayTimes: [],
      saturdayTimes: [],
    },
  ],
  okayama: [
    {
      id: 'okayama_tsushima_47',
      campusTags: ['津島'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '岡山駅西口 ⇔ 岡大入口・岡大西門（岡電バス 47系統）',
      origin: '岡山駅西口（22番のりば）',
      destination: '岡大入口・岡大西門・岡大東門',
      rideMinutes: 12,
      fareLabel: '岡電バス路線運賃（ICOCA/Hareca対応）',
      serviceSummary: '平日・土休日運行（朝08時台 10〜15分・日中 30〜40分・終発19:40頃）',
      note: '「岡山大学・岡山理科大学」行がキャンパス周辺に停車します。JR津山線「法界院駅」からは徒歩10〜15分。',
      officialUrl: 'https://okayama-kido.co.jp/bus/',
      weekdayTimes: mergeSortedTimes(
        ['07:20', '07:45'],
        buildIntervalTimes(8, 0, 9, 0, 12),
        buildIntervalTimes(9, 30, 17, 30, 35),
        ['18:05', '18:35', '19:10', '19:40']
      ),
      saturdayTimes: buildIntervalTimes(7, 45, 19, 15, 45),
      holidayTimes: buildIntervalTimes(8, 0, 19, 0, 50),
      returnTrip: {
        origin: '岡大入口・岡大西門',
        destination: '岡山駅西口',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            ['07:20', '07:45'],
            buildIntervalTimes(8, 0, 9, 0, 12),
            buildIntervalTimes(9, 30, 17, 30, 35),
            ['18:05', '18:35', '19:10', '19:40']
          ),
          15
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 45, 19, 15, 45), 15),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 0, 19, 0, 50), 15),
      },
    },
    {
      id: 'okayama_shikata_2h',
      campusTags: ['鹿田'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '岡山駅東口 ⇔ 大学病院・大学病院入口（岡電バス 2H・12・22系統）',
      origin: '岡山駅東口（3・4番のりば）',
      destination: '大学病院（構内）/ 大学病院入口',
      rideMinutes: 10,
      fareLabel: '岡電バス路線運賃',
      serviceSummary: '平日・土休日運行（日中 15〜20分間隔・清輝橋電停徒歩8分）',
      note: '4番のりば【2H】系統「大学病院」行が構内に直結するほか、3・4番のりば市役所経由【12】【22】系統も利用できます。',
      officialUrl: 'https://okayama-kido.co.jp/bus/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(7, 0, 9, 45, 15),
        buildIntervalTimes(10, 0, 17, 0, 20),
        buildIntervalTimes(17, 15, 20, 30, 20)
      ),
      saturdayTimes: buildIntervalTimes(7, 30, 20, 0, 25),
      holidayTimes: buildIntervalTimes(8, 0, 19, 30, 30),
      returnTrip: {
        origin: '大学病院（構内）/ 大学病院入口',
        destination: '岡山駅東口',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(7, 0, 9, 45, 15),
            buildIntervalTimes(10, 0, 17, 0, 20),
            buildIntervalTimes(17, 15, 20, 30, 20)
          ),
          12
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 30, 20, 0, 25), 12),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 0, 19, 30, 30), 12),
      },
    },
  ],
  niigata: [
    {
      id: 'niigata_ikarashi_w2',
      campusTags: ['五十嵐', '旭町'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '新潟駅 ⇔ 旭町・新大正門・中門・西門（新潟交通 W2 西小針線）',
      origin: '新潟駅バスターミナル（7番のりば）',
      destination: '市役所前（旭町）/ 新大正門・新大中門・新大西門（五十嵐）',
      rideMinutes: 45,
      fareLabel: '新潟交通路線運賃（りゅーと・Suica対応）',
      serviceSummary: '平日・土休日運行（朝夕10〜15分・日中15〜30分・終発22時台）',
      note: '「新潟大学」行または西小針・新潟大学経由「内野営業所」行に乗車。W21等の各系統が五十嵐キャンパス前に直通します。',
      officialUrl: 'https://www.niigata-kotsu.co.jp/~noriai/route-bus/timetable/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(6, 20, 9, 40, 12),
        buildIntervalTimes(10, 0, 17, 0, 20),
        buildIntervalTimes(17, 15, 22, 0, 15)
      ),
      saturdayTimes: buildIntervalTimes(6, 45, 21, 30, 25),
      holidayTimes: buildIntervalTimes(7, 15, 21, 0, 30),
      returnTrip: {
        origin: '新大西門・中門・正門（五十嵐）/ 市役所前（旭町）',
        destination: '新潟駅バスターミナル',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(6, 20, 9, 40, 12),
            buildIntervalTimes(10, 0, 17, 0, 20),
            buildIntervalTimes(17, 15, 22, 0, 15)
          ),
          45
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(6, 45, 21, 30, 25), 45),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 15, 21, 0, 30), 45),
      },
    },
  ],
  shinshu: [
    {
      id: 'shinshu_matsumoto_bus',
      campusTags: ['松本'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '松本駅お城口 ⇔ 信州大学前（アルピコ交通 信大横田循環・浅間線）',
      origin: 'JR松本駅お城口（23番のりば / 21番信大病院行）',
      destination: '信州大学前 / 大学西門 / 信大病院玄関前',
      rideMinutes: 15,
      fareLabel: '¥220（キャッシュレス ¥200）',
      serviceSummary: '平日・土休日運行（朝7〜8時台 10〜20分・日中20〜30分目安）',
      note: '信大横田循環線・浅間線は23番のりば（約15分）、医学部・信大病院方面は21番のりば「北市内線」等（約20分）です。',
      officialUrl: 'https://www.alpico.co.jp/traffic/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(6, 15, 7, 15, 20),
        buildIntervalTimes(7, 30, 9, 30, 12),
        buildIntervalTimes(9, 50, 17, 10, 25),
        buildIntervalTimes(17, 25, 21, 25, 20)
      ),
      saturdayTimes: buildIntervalTimes(6, 30, 21, 0, 30),
      holidayTimes: buildIntervalTimes(7, 0, 20, 30, 35),
      returnTrip: {
        origin: '信州大学前 / 信大病院玄関前',
        destination: 'JR松本駅お城口',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(6, 15, 7, 15, 20),
            buildIntervalTimes(7, 30, 9, 30, 12),
            buildIntervalTimes(9, 50, 17, 10, 25),
            buildIntervalTimes(17, 25, 21, 25, 20)
          ),
          15
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(6, 30, 21, 0, 30), 15),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 0, 20, 30, 35), 15),
      },
    },
    {
      id: 'shinshu_nagano_ueda_ina',
      campusTags: ['長野（工学・教育）', '上田', '伊那'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '長野・上田・伊那 各キャンパス接続バス（アルピコ/長電/千曲/JRバス）',
      origin: '長野駅（7・21番）/ 上田駅 / 伊那バスターミナル',
      destination: '信大教育学部前 / 信大工学部 / イオン上田前 / 大学入口',
      rideMinutes: 10,
      fareLabel: '各社路線運賃',
      serviceSummary: '平日・土休日運行（概ね20〜40分間隔目安）',
      note: '教育学部は長野駅善光寺口7番、工学部は東口21番長電バス（約5分）、上田は千曲・上田バス、伊那はJRバス関東「西箕輪線」（約17分）です。',
      officialUrl: 'https://www.shinshu-u.ac.jp/access/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(7, 0, 9, 30, 20),
        buildIntervalTimes(10, 0, 17, 0, 30),
        buildIntervalTimes(17, 20, 20, 40, 25)
      ),
      saturdayTimes: buildIntervalTimes(7, 30, 20, 0, 40),
      holidayTimes: buildIntervalTimes(8, 0, 19, 30, 40),
      returnTrip: {
        origin: '信大教育学部前 / 信大工学部 / 上田・伊那各停',
        destination: '長野駅 / 上田駅 / 伊那バスターミナル',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(7, 0, 9, 30, 20),
            buildIntervalTimes(10, 0, 17, 0, 30),
            buildIntervalTimes(17, 20, 20, 40, 25)
          ),
          12
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 30, 20, 0, 40), 12),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 0, 19, 30, 40), 12),
      },
    },
  ],
  ynu: [
    {
      id: 'ynu_tokiwadai_sotetsu',
      campusTags: ['常盤台'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '横浜駅西口 ⇔ 横浜国立大学正門前（相鉄バス 浜10 / 市営 201・329）',
      origin: '横浜駅西口（10番相鉄 / 14番市営）',
      destination: '横浜国立大学正門前・国大中央',
      rideMinutes: 14,
      fareLabel: '相鉄・横浜市営バス ¥220〜¥240目安',
      serviceSummary: '平日構内乗入（朝8〜10分・日中15分目安）／土日祝は構外バス停（20〜30分目安）',
      note: '構内乗り入れバスは原則平日のみ運行。土休日・休講期は周辺停留所または相鉄・JR直通線「羽沢横浜国大駅」を利用します。',
      officialUrl: 'https://www.sotetsu.co.jp/bus/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(7, 30, 9, 45, 10),
        buildIntervalTimes(10, 0, 17, 0, 15),
        buildIntervalTimes(17, 15, 21, 0, 15)
      ),
      saturdayTimes: buildIntervalTimes(8, 0, 20, 30, 25),
      holidayTimes: buildIntervalTimes(8, 30, 20, 0, 30),
      returnTrip: {
        origin: '横浜国立大学正門前・国大中央',
        destination: '横浜駅西口',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(7, 30, 9, 45, 10),
            buildIntervalTimes(10, 0, 17, 0, 15),
            buildIntervalTimes(17, 15, 21, 0, 15)
          ),
          15
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 0, 20, 30, 25), 15),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 30, 20, 0, 30), 15),
      },
    },
  ],
  tufs: [
    {
      id: 'tufs_fuchu_cho33',
      campusTags: ['府中'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '調布駅北口 ⇔ 東京外国語大学前 ⇔ 多磨駅（京王バス 調33）',
      origin: '京王線 調布駅北口 / 西武線 多磨駅',
      destination: '東京外国語大学前 / 東京外大北口',
      rideMinutes: 25,
      fareLabel: '京王バス路線運賃（多磨駅からは徒歩約10〜12分）',
      serviceSummary: '平日・土休日運行（京王バス 調33 約15〜25分間隔・06:30〜22:00頃）',
      note: '多磨駅から徒歩約10〜12分。京王線調布駅北口からは飛田給駅北口経由の京王バス調33系統でキャンパス前に直接アクセスできます。',
      officialUrl: 'https://www.tufs.ac.jp/abouttufs/contactus/access.html',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(6, 30, 9, 45, 15),
        buildIntervalTimes(10, 5, 17, 5, 20),
        buildIntervalTimes(17, 20, 22, 0, 20)
      ),
      saturdayTimes: buildIntervalTimes(7, 0, 21, 30, 25),
      holidayTimes: buildIntervalTimes(7, 30, 21, 0, 25),
      returnTrip: {
        origin: '東京外国語大学前 / 東京外大北口',
        destination: '調布駅北口 / 多磨駅',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(6, 30, 9, 45, 15),
            buildIntervalTimes(10, 5, 17, 5, 20),
            buildIntervalTimes(17, 20, 22, 0, 20)
          ),
          25
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 0, 21, 30, 25), 25),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 30, 21, 0, 25), 25),
      },
    },
  ],
  ocha: [
    {
      id: 'ocha_otsuka_to02',
      campusTags: ['大塚'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '大塚駅前・茗荷谷駅前 ⇔ 大塚二丁目（都営バス 都02・都02乙）',
      origin: 'JR大塚駅前 / 茗荷谷駅前 / 池袋駅東口',
      destination: '大塚二丁目（お茶の水女子大学正門前）',
      rideMinutes: 6,
      fareLabel: '都営バス ¥210（茗荷谷駅から1区間・徒歩約7分）',
      serviceSummary: '平日・土休日運行（都02は高頻度 約6〜10分間隔・都バス接近対応）',
      note: '都営バス「都02（大塚駅前〜錦糸町駅前）」「都02乙（池袋駅東口〜一ツ橋）」が「大塚二丁目」に停車（下車徒歩1分）。',
      officialUrl: 'https://tobus.jp/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(6, 30, 9, 45, 8),
        buildIntervalTimes(9, 55, 17, 5, 10),
        buildIntervalTimes(17, 15, 22, 15, 8)
      ),
      saturdayTimes: buildIntervalTimes(7, 0, 22, 0, 12),
      holidayTimes: buildIntervalTimes(7, 15, 21, 30, 15),
      returnTrip: {
        origin: '大塚二丁目（お茶の水女子大学正門前）',
        destination: 'JR大塚駅前 / 茗荷谷駅前 / 池袋駅東口',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(6, 30, 9, 45, 8),
            buildIntervalTimes(9, 55, 17, 5, 10),
            buildIntervalTimes(17, 15, 22, 15, 8)
          ),
          6
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 0, 22, 0, 12), 6),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 15, 21, 30, 15), 6),
      },
    },
  ],
  tmu: [
    {
      id: 'tmu_intercampus_hino',
      campusTags: ['南大沢', '日野'],
      routeKind: 'shuttle',
      scheduleAccuracy: 'estimated',
      routeName: '南大沢 ⇔ 日野 キャンパス間連絡バス（都立大）',
      origin: '南大沢キャンパス',
      destination: '日野キャンパス',
      rideMinutes: 25,
      fareLabel: '学内連絡バス（授業・実習移動向け）',
      serviceSummary: '前期・後期授業日運行（概ね1日8〜10往復・60〜90分間隔目安）',
      note: '日野キャンパスへはJR豊田駅北口発・京王バス「豊56」系統（「東京都立大学入口」下車）も運行されています。',
      officialUrl: 'https://www.tmu.ac.jp/campus_guide/access.html',
      weekdayTimes: ['08:15', '09:30', '10:30', '12:15', '13:30', '14:40', '16:15', '17:50'],
      saturdayTimes: [],
      returnTrip: {
        origin: '日野キャンパス',
        destination: '南大沢キャンパス',
        serviceSummary: '授業日平日のみ運行（所要約25分）',
        weekdayTimes: ['08:50', '10:05', '11:10', '12:55', '14:05', '15:15', '16:50', '18:25'],
        saturdayTimes: [],
      },
    },
    {
      id: 'tmu_hino_keio56',
      campusTags: ['日野', '荒川'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: 'JR豊田駅北口 ⇔ 東京都立大学入口（京王バス 豊56系統）',
      origin: 'JR中央線 豊田駅北口',
      destination: '東京都立大学入口（日野キャンパス）',
      rideMinutes: 10,
      fareLabel: '京王バス路線運賃',
      serviceSummary: '平日・土休日運行（豊56 概ね15〜25分間隔・荒川は駅徒歩3分）',
      note: '南大沢は京王相模原線「南大沢駅」改札出てすぐ、荒川は都電荒川線・日暮里舎人ライナー「熊野前駅」徒歩3分です。',
      officialUrl: 'https://www.bus-navi.com/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(7, 0, 9, 45, 15),
        buildIntervalTimes(10, 0, 17, 0, 25),
        buildIntervalTimes(17, 15, 21, 30, 18)
      ),
      saturdayTimes: buildIntervalTimes(7, 30, 21, 0, 25),
      holidayTimes: buildIntervalTimes(8, 0, 20, 30, 30),
      returnTrip: {
        origin: '東京都立大学入口（日野キャンパス）',
        destination: 'JR豊田駅北口',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(7, 0, 9, 45, 15),
            buildIntervalTimes(10, 0, 17, 0, 25),
            buildIntervalTimes(17, 15, 21, 30, 18)
          ),
          10
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 30, 21, 0, 25), 10),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 0, 20, 30, 30), 10),
      },
    },
  ],
  sophia: [
    {
      id: 'sophia_mejiro_shiro61',
      campusTags: ['目白聖母'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '目白駅前 ⇔ 聖母病院入口（都営バス 白61・池65系統）',
      origin: 'JR目白駅前（2番のりば）',
      destination: '聖母病院入口（目白聖母キャンパス）',
      rideMinutes: 5,
      fareLabel: '都営バス ¥210（IC対応）',
      serviceSummary: '平日・土休日運行（白61/池65 約10〜15分間隔）',
      note: '看護学科の目白聖母キャンパス最寄り。「白61（練馬車庫・練馬駅行）」「池65」が停車します（「学05」は非停車のため注意）。',
      officialUrl: 'https://tobus.jp/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(6, 40, 9, 40, 10),
        buildIntervalTimes(9, 52, 17, 0, 12),
        buildIntervalTimes(17, 10, 22, 0, 10)
      ),
      saturdayTimes: buildIntervalTimes(7, 0, 21, 45, 15),
      holidayTimes: buildIntervalTimes(7, 30, 21, 15, 15),
      returnTrip: {
        origin: '聖母病院入口（目白聖母キャンパス）',
        destination: 'JR目白駅前',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(6, 40, 9, 40, 10),
            buildIntervalTimes(9, 52, 17, 0, 12),
            buildIntervalTimes(17, 10, 22, 0, 10)
          ),
          6
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 0, 21, 45, 15), 6),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 30, 21, 15, 15), 6),
      },
    },
    {
      id: 'sophia_yotsuya_access',
      campusTags: ['四谷'],
      routeKind: 'station_walk',
      routeName: '四ツ谷駅 徒歩5分（四谷キャンパス）',
      origin: 'JR・東京メトロ 四ツ谷駅',
      destination: '上智大学 四谷キャンパス',
      rideMinutes: 5,
      fareLabel: '麹町口・赤坂口 徒歩約5分',
      serviceSummary: '都心メインキャンパスのため鉄道アクセスが中心',
      note: 'JR中央線・総武線、東京メトロ丸ノ内線・南北線「四ツ谷駅」麹町口・赤坂口から徒歩5分です。',
      officialUrl: 'https://www.sophia.ac.jp/jpn/aboutsophia/access/',
      weekdayTimes: [],
      saturdayTimes: [],
    },
  ],
  aogaku: [
    {
      id: 'aogaku_aoyama_toei',
      campusTags: ['青山', '相模原'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '渋谷駅前 ⇔ 青山学院前（都営バス 渋88 / 淵野辺方面 神奈中 相02）',
      origin: '渋谷駅前（青山）/ 淵野辺駅（相模原）',
      destination: '青山学院前 / 相模原キャンパス周辺',
      rideMinutes: 8,
      fareLabel: '都営・神奈中バス路線運賃',
      serviceSummary: '平日・土休日運行（渋88 約12〜20分間隔・淵野辺駅徒歩7分）',
      note: '青山は表参道駅徒歩5分・渋谷駅徒歩10分＋都営バス渋88系統。相模原はJR淵野辺駅北口徒歩7分＋周辺神奈中バス相02/05系統。',
      officialUrl: 'https://www.aoyama.ac.jp/outline/campus/access.html',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(7, 0, 9, 45, 12),
        buildIntervalTimes(10, 0, 17, 0, 15),
        buildIntervalTimes(17, 15, 22, 0, 15)
      ),
      saturdayTimes: buildIntervalTimes(7, 30, 21, 30, 20),
      holidayTimes: buildIntervalTimes(8, 0, 21, 0, 20),
      returnTrip: {
        origin: '青山学院前 / 相模原キャンパス周辺',
        destination: '渋谷駅前 / 淵野辺駅',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(7, 0, 9, 45, 12),
            buildIntervalTimes(10, 0, 17, 0, 15),
            buildIntervalTimes(17, 15, 22, 0, 15)
          ),
          10
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 30, 21, 30, 20), 10),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 0, 21, 0, 20), 10),
      },
    },
  ],
  rikkyo: [
    {
      id: 'rikkyo_niiza_shuttle',
      campusTags: ['新座'],
      routeKind: 'shuttle',
      scheduleAccuracy: 'estimated',
      routeName: '志木駅南口 / 新座駅 ⇔ 新座キャンパス（立教無料スクールバス）',
      origin: '志木駅南口 / JR新座駅',
      destination: '立教大学 新座キャンパス',
      rideMinutes: 7,
      fareLabel: '無料（学生・教職員対象）',
      serviceSummary: '授業日運行（朝は新座駅発運行・志木駅発は昼〜夜 12:00〜21:00運行）',
      note: '朝の志木駅→新座キャンパス間はスクールバス運行がないため徒歩約15分または西武バス「立教前」下車（約10分）を利用します。',
      officialUrl: 'https://www.rikkyo.ac.jp/access/niiza/',
      weekdayTimes: mergeSortedTimes(
        ['08:25', '08:50', '09:30', '10:05'],
        buildIntervalTimes(12, 0, 20, 45, 15)
      ),
      saturdayTimes: ['08:35', '10:05', ...buildIntervalTimes(12, 15, 18, 15, 30)],
      returnTrip: {
        origin: '立教大学 新座キャンパス',
        destination: '志木駅南口 / JR新座駅',
        serviceSummary: '昼〜夜間帯（12:00〜21:00頃・約15〜20分間隔）に志木・新座駅行き運行',
        weekdayTimes: buildIntervalTimes(12, 0, 21, 0, 15),
        saturdayTimes: buildIntervalTimes(12, 30, 18, 30, 30),
      },
    },
    {
      id: 'rikkyo_niiza_seibu',
      campusTags: ['新座'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '志木駅南口 / 新座駅南口 ⇔ 立教前（西武バス）',
      origin: '東武 志木駅南口 / JR 新座駅南口',
      destination: '立教前（新座キャンパス）',
      rideMinutes: 10,
      fareLabel: '西武バス路線運賃',
      serviceSummary: '平日・土休日運行（約15〜20分間隔・06:30〜22:00頃）',
      note: 'スクールバス運休時間帯や休日の新座キャンパス通学に利用できます。',
      officialUrl: 'https://www.seibubus.co.jp/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(6, 30, 9, 45, 15),
        buildIntervalTimes(10, 0, 17, 0, 20),
        buildIntervalTimes(17, 15, 22, 0, 15)
      ),
      saturdayTimes: buildIntervalTimes(7, 0, 21, 30, 20),
      holidayTimes: buildIntervalTimes(7, 30, 21, 0, 25),
      returnTrip: {
        origin: '立教前（新座キャンパス）',
        destination: '志木駅南口 / 新座駅南口',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(6, 30, 9, 45, 15),
            buildIntervalTimes(10, 0, 17, 0, 20),
            buildIntervalTimes(17, 15, 22, 0, 15)
          ),
          10
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 0, 21, 30, 20), 10),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 30, 21, 0, 25), 10),
      },
    },
    {
      id: 'rikkyo_ikebukuro_access',
      campusTags: ['池袋'],
      routeKind: 'station_walk',
      routeName: '池袋駅 徒歩7分（池袋キャンパス）',
      origin: 'JR・東武・西武・メトロ 池袋駅',
      destination: '立教大学 池袋キャンパス',
      rideMinutes: 7,
      fareLabel: '池袋駅西口 C3出口徒歩約7分',
      serviceSummary: '要町駅・椎名町駅からも徒歩圏内',
      note: '池袋駅西口から立教通りを直進して徒歩約7分。有楽町線・副都心線「要町駅」6番出口からも徒歩約6分です。',
      officialUrl: 'https://www.rikkyo.ac.jp/access/ikebukuro/',
      weekdayTimes: [],
      saturdayTimes: [],
    },
  ],
  icu: [
    {
      id: 'icu_mitaka_odakyu',
      campusTags: ['三鷹'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '武蔵境駅（境93）・三鷹駅（鷹51）⇔ 国際基督教大学構内（小田急バス）',
      origin: '武蔵境駅南口（2番）/ 三鷹駅南口（5番）',
      destination: '国際基督教大学（構内終点）',
      rideMinutes: 10,
      fareLabel: '小田急バス路線運賃（ICカード対応）',
      serviceSummary: '平日・土休日運行（朝7〜12分・日中15〜20分・終発22:30頃）',
      note: '鷹51系統は調布駅北口行等もあるため、必ず「ICU 国際基督教大学」行にご乗車ください。',
      officialUrl: 'https://www.odakyubus.co.jp/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(6, 30, 9, 45, 10),
        buildIntervalTimes(10, 0, 17, 0, 15),
        buildIntervalTimes(17, 15, 22, 30, 12)
      ),
      saturdayTimes: buildIntervalTimes(7, 0, 22, 0, 20),
      holidayTimes: buildIntervalTimes(7, 30, 21, 30, 20),
      returnTrip: {
        origin: '国際基督教大学（構内終点）',
        destination: '武蔵境駅南口 / 三鷹駅南口',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(6, 30, 9, 45, 10),
            buildIntervalTimes(10, 0, 17, 0, 15),
            buildIntervalTimes(17, 15, 22, 30, 12)
          ),
          12
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 0, 22, 0, 20), 12),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 30, 21, 30, 20), 12),
      },
    },
  ],
  nihon: [
    {
      id: 'nihon_tsudanuma_keisei',
      campusTags: ['津田沼・船橋'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: 'JR津田沼駅北口 ⇔ 日大生産工学部・日大実籾（京成バス）',
      origin: 'JR津田沼駅北口（4番・5番のりば）',
      destination: '日大生産工学部 / 日大実籾',
      rideMinutes: 10,
      fareLabel: '京成バス路線運賃（京成大久保駅徒歩10分）',
      serviceSummary: '平日・土休日運行（津03等 朝5〜10分・日中12〜15分・終発22時台）',
      note: '津田沼・実籾キャンパスへの主要バス路線。',
      officialUrl: 'https://www.keiseibus.co.jp/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(6, 30, 9, 45, 8),
        buildIntervalTimes(10, 0, 17, 0, 12),
        buildIntervalTimes(17, 15, 22, 15, 10)
      ),
      saturdayTimes: buildIntervalTimes(7, 0, 22, 0, 15),
      holidayTimes: buildIntervalTimes(7, 30, 21, 30, 20),
      returnTrip: {
        origin: '日大生産工学部 / 日大実籾',
        destination: 'JR津田沼駅北口',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(6, 30, 9, 45, 8),
            buildIntervalTimes(10, 0, 17, 0, 12),
            buildIntervalTimes(17, 15, 22, 15, 10)
          ),
          12
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 0, 22, 0, 15), 12),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 30, 21, 30, 20), 12),
      },
    },
    {
      id: 'nihon_sangenjaya_tokyu',
      campusTags: ['三軒茶屋', '桜上水', '水道橋・神田'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '祐天寺・三軒茶屋 ⇔ 日大前（東急バス 黒06）/ 水道橋・桜上水駅徒歩',
      origin: '東急 祐天寺駅 / 三軒茶屋駅 / 桜上水・水道橋',
      destination: '日大前（三軒茶屋）/ 桜上水・水道橋キャンパス',
      rideMinutes: 10,
      fareLabel: '東急バス路線運賃（三軒茶屋・桜上水・水道橋徒歩圏）',
      serviceSummary: '平日・土休日運行（黒06 約10〜15分間隔・駅徒歩通学も可）',
      note: '三軒茶屋キャンパスは祐天寺駅・三軒茶屋駅から東急バス黒06系統「日大前」下車が便利です。',
      officialUrl: 'https://www.tokyubus.co.jp/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(6, 40, 9, 40, 10),
        buildIntervalTimes(9, 55, 17, 0, 15),
        buildIntervalTimes(17, 12, 22, 0, 12)
      ),
      saturdayTimes: buildIntervalTimes(7, 0, 21, 30, 15),
      holidayTimes: buildIntervalTimes(7, 30, 21, 0, 20),
      returnTrip: {
        origin: '日大前（三軒茶屋）',
        destination: '祐天寺駅 / 三軒茶屋駅',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(6, 40, 9, 40, 10),
            buildIntervalTimes(9, 55, 17, 0, 15),
            buildIntervalTimes(17, 12, 22, 0, 12)
          ),
          10
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 0, 21, 30, 15), 10),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 30, 21, 0, 20), 10),
      },
    },
  ],
  komazawa: [
    {
      id: 'komazawa_tokyu_shibu11',
      campusTags: ['駒沢'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '渋谷駅・自由が丘・田園調布 ⇔ 駒沢大学駅前（東急バス 渋11）',
      origin: '渋谷駅 / 自由が丘駅入口 / 田園調布駅',
      destination: '駒沢大学駅前（駒沢キャンパス徒歩圏）',
      rideMinutes: 20,
      fareLabel: '東急バス ¥230均一目安',
      serviceSummary: '平日・土休日運行（渋11 約10〜15分間隔・東急田園都市線徒歩10分）',
      note: '東急田園都市線・駒沢大学駅からの徒歩アクセスに加え、渋谷・自由が丘・田園調布方面から東急バス渋11系統が利用できます。',
      officialUrl: 'https://www.tokyubus.co.jp/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(6, 30, 9, 45, 10),
        buildIntervalTimes(10, 0, 17, 0, 15),
        buildIntervalTimes(17, 12, 22, 30, 12)
      ),
      saturdayTimes: buildIntervalTimes(7, 0, 22, 0, 15),
      holidayTimes: buildIntervalTimes(7, 30, 21, 30, 15),
      returnTrip: {
        origin: '駒沢大学駅前（駒沢キャンパス徒歩圏）',
        destination: '渋谷駅 / 自由が丘駅 / 田園調布駅',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(6, 30, 9, 45, 10),
            buildIntervalTimes(10, 0, 17, 0, 15),
            buildIntervalTimes(17, 12, 22, 30, 12)
          ),
          20
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 0, 22, 0, 15), 20),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 30, 21, 30, 15), 20),
      },
    },
  ],
  senshu: [
    {
      id: 'senshu_ikuta_odakyu',
      campusTags: ['生田', '神田'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '向ヶ丘遊園駅 / あざみ野駅 ⇔ 専修大学前（小田急・川崎市バス・直行便）',
      origin: '小田急線 向ヶ丘遊園駅 / 田園都市線 あざみ野駅',
      destination: '専修大学前・専修大学（生田）/ 神保町・九段下（神田）',
      rideMinutes: 10,
      fareLabel: '路線運賃（向ヶ丘遊園徒歩14分・神田は神保町徒歩1〜3分）',
      serviceSummary: '平日・土休日運行（朝8〜12分・日中15〜20分・あざみ野直行あり）',
      note: '神田キャンパスは神保町駅・九段下駅徒歩1〜3分・水道橋駅徒歩7分。生田キャンパスへは向ヶ丘遊園・生田・あざみ野駅発バスが便利です。',
      officialUrl: 'https://www.odakyubus.co.jp/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(7, 0, 9, 45, 10),
        buildIntervalTimes(10, 0, 17, 0, 18),
        buildIntervalTimes(17, 15, 21, 30, 15)
      ),
      saturdayTimes: buildIntervalTimes(7, 30, 21, 0, 20),
      holidayTimes: buildIntervalTimes(8, 0, 20, 30, 25),
      returnTrip: {
        origin: '専修大学前・専修大学（生田）',
        destination: '向ヶ丘遊園駅 / あざみ野駅',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(7, 0, 9, 45, 10),
            buildIntervalTimes(10, 0, 17, 0, 18),
            buildIntervalTimes(17, 15, 21, 30, 15)
          ),
          12
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 30, 21, 0, 20), 12),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 0, 20, 30, 25), 12),
      },
    },
  ],
  kindai: [
    {
      id: 'kindai_yaenosato_100yen',
      campusTags: ['東大阪'],
      routeKind: 'shuttle',
      scheduleAccuracy: 'estimated',
      routeName: '八戸ノ里駅前 ⇔ 近畿大学東門前（近鉄バス 直行100円バス）',
      origin: '近鉄奈良線 八戸ノ里駅前（1番のりば）',
      destination: '近畿大学東門前（直行ノンストップ）',
      rideMinutes: 6,
      fareLabel: '大人 ¥100（現金・IC対応）',
      serviceSummary: '授業日平日・土曜 07:30〜19:00頃運行（朝5〜10分・日中10〜15分間隔目安）',
      note: '長瀬駅（徒歩10分）のほか、八戸ノ里駅からの直行100円バスや俊徳道駅発着便が利用できます。',
      officialUrl: 'https://www.kindai.ac.jp/access/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(7, 30, 10, 0, 8),
        buildIntervalTimes(10, 15, 16, 30, 15),
        buildIntervalTimes(16, 45, 19, 0, 12)
      ),
      saturdayTimes: buildIntervalTimes(7, 45, 17, 30, 15),
      returnTrip: {
        origin: '近畿大学東門前（東大阪）',
        destination: '八戸ノ里駅前（直行）',
        serviceSummary: '授業日平日・土曜運行（八戸ノ里駅前行き直行100円バス）',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(7, 30, 10, 0, 8),
            buildIntervalTimes(10, 15, 16, 30, 15),
            buildIntervalTimes(16, 45, 19, 0, 12)
          ),
          10
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 45, 17, 30, 15), 10),
      },
    },
    {
      id: 'kindai_nara_tomio',
      campusTags: ['奈良'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '近鉄富雄駅 ⇔ 近畿大学（奈良交通 農学部線）',
      origin: '近鉄奈良線 富雄駅',
      destination: '近畿大学（奈良キャンパス）',
      rideMinutes: 10,
      fareLabel: '奈良交通路線運賃',
      serviceSummary: '平日の通学ピーク時は3〜5分間隔・日中約15分間隔運行',
      note: '農学部（奈良キャンパス）公式のバスダイヤカレンダーにあわせて運行されます。',
      officialUrl: 'https://www.narakotsu.co.jp/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(7, 30, 9, 45, 5),
        buildIntervalTimes(10, 0, 16, 45, 15),
        buildIntervalTimes(17, 0, 20, 30, 12)
      ),
      saturdayTimes: buildIntervalTimes(8, 0, 18, 30, 25),
      holidayTimes: buildIntervalTimes(8, 30, 17, 30, 40),
      returnTrip: {
        origin: '近畿大学（奈良キャンパス）',
        destination: '近鉄富雄駅',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(7, 30, 9, 45, 5),
            buildIntervalTimes(10, 0, 16, 45, 15),
            buildIntervalTimes(17, 0, 20, 30, 12)
          ),
          12
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 0, 18, 30, 25), 12),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 30, 17, 30, 40), 12),
      },
    },
    {
      id: 'kindai_sayama_nankai',
      campusTags: ['おおさかメディカル'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '泉ヶ丘駅・金剛駅 ⇔ 近大おおさかメディカルキャンパス前（南海バス 270等）',
      origin: '泉ヶ丘駅（北側3番）/ 金剛駅（西側5番）',
      destination: '近大おおさかメディカルキャンパス前',
      rideMinutes: 15,
      fareLabel: '南海バス路線運賃',
      serviceSummary: '平日・土休日運行（約15〜20分間隔・270系統含む）',
      note: '旧「三原台南」から改称された新停留所直結。泉北高速・南海高野線主要駅からアクセスできます。',
      officialUrl: 'https://www.kindai.ac.jp/access/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(7, 0, 9, 45, 15),
        buildIntervalTimes(10, 0, 17, 0, 20),
        buildIntervalTimes(17, 15, 21, 30, 15)
      ),
      saturdayTimes: buildIntervalTimes(7, 30, 21, 0, 20),
      holidayTimes: buildIntervalTimes(8, 0, 20, 30, 25),
      returnTrip: {
        origin: '近大おおさかメディカルキャンパス前',
        destination: '泉ヶ丘駅 / 金剛駅',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(7, 0, 9, 45, 15),
            buildIntervalTimes(10, 0, 17, 0, 20),
            buildIntervalTimes(17, 15, 21, 30, 15)
          ),
          16
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 30, 21, 0, 20), 16),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 0, 20, 30, 25), 16),
      },
    },
  ],
  ryukoku: [
    {
      id: 'ryukoku_seta_teisan',
      campusTags: ['瀬田'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: 'JR瀬田駅 ⇔ 龍谷大学（帝産バス / 近江・京阪京都交通直行便）',
      origin: 'JR瀬田駅（3番のりば）/ 大津・大津京 / 中書島',
      destination: '龍谷大学（瀬田キャンパス）',
      rideMinutes: 8,
      fareLabel: '帝産バス等 路線運賃（瀬田駅発直行便あり）',
      serviceSummary: '朝ピーク5〜8分・日中15〜20分間隔目安（土日祝30分目安・特別ダイヤあり）',
      note: '石山・南草津発の帝産バス、大津・大津京発の近江鉄道直行便、中書島発の京阪京都交通直行便（約30分）も運行。',
      officialUrl: 'https://www.ryukoku.ac.jp/about/campus_traffic/traffic/t_seta.html',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(6, 50, 7, 50, 15),
        buildIntervalTimes(8, 0, 9, 45, 6),
        buildIntervalTimes(10, 0, 17, 0, 18),
        buildIntervalTimes(17, 12, 22, 0, 12)
      ),
      saturdayTimes: buildIntervalTimes(7, 30, 21, 0, 25),
      holidayTimes: buildIntervalTimes(8, 0, 20, 30, 30),
      returnTrip: {
        origin: '龍谷大学（瀬田キャンパス）',
        destination: 'JR瀬田駅 / 大津 / 中書島',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(6, 50, 7, 50, 15),
            buildIntervalTimes(8, 0, 9, 45, 6),
            buildIntervalTimes(10, 0, 17, 0, 18),
            buildIntervalTimes(17, 12, 22, 0, 12)
          ),
          10
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 30, 21, 0, 25), 10),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 0, 20, 30, 30), 10),
      },
    },
    {
      id: 'ryukoku_intercampus_shuttle',
      campusTags: ['深草', '瀬田', '大宮'],
      routeKind: 'shuttle',
      scheduleAccuracy: 'estimated',
      routeName: '深草 ⇔ 瀬田 / 深草 ⇔ 大宮 学内無料スクールバス',
      origin: '深草キャンパス',
      destination: '瀬田キャンパス（約40分）/ 大宮キャンパス（約20分）',
      rideMinutes: 40,
      fareLabel: '学生・教職員無料（学内者専用）',
      serviceSummary: '授業期間平日運行（概ね30〜60分間隔・一般/学外者は乗車不可）',
      note: '深草キャンパスへは京阪「龍谷大前深草駅」徒歩3分、市バス「龍谷大学前」も利用できます。',
      officialUrl: 'https://www.ryukoku.ac.jp/about/campus_traffic/',
      weekdayTimes: mergeSortedTimes(
        ['08:05', '08:30', '09:15', '10:15', '11:30', '12:30', '13:30', '14:40', '15:50', '16:45', '17:50', '18:35']
      ),
      saturdayTimes: [],
      returnTrip: {
        origin: '瀬田キャンパス / 大宮キャンパス',
        destination: '深草キャンパス',
        serviceSummary: '授業期間平日運行（復路も概ね30〜60分間隔）',
        weekdayTimes: ['09:05', '10:05', '11:15', '12:15', '13:15', '14:30', '15:30', '16:40', '17:35', '18:40', '19:30'],
        saturdayTimes: [],
      },
    },
  ],
  kyotosangyo: [
    {
      id: 'kyotosangyo_kitaoji_kita3',
      campusTags: ['神山'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'official',
      routeName: '北大路バスターミナル ⇔ 京都産業大学前（京都市バス 北3号系統）',
      origin: '地下鉄北大路駅（北大路BT）',
      destination: '京都産大前（神山キャンパス）',
      rideMinutes: 20,
      fareLabel: '京都市バス ¥230均一（IC対応）',
      serviceSummary: '京都市交通局公式時刻表準拠（平日81本・土休日40本／京都バス共同便含む）',
      note: '地下鉄烏丸線・北大路駅直結の北大路BTから京都産大前へ直通します。京都大学休校日運休便を含む公式ダイヤ準拠です。',
      officialUrl: 'https://www2.city.kyoto.lg.jp/kotsu/busdia/hyperdia/70711001.htm',
      weekdayTimes: [
        '06:14', '06:39', '06:51', '07:03', '07:10', '07:17', '07:28', '07:35', '07:42', '07:49',
        '07:55', '08:02', '08:08', '08:15', '08:19', '08:23', '08:26', '08:29', '08:35', '08:49',
        '09:03', '09:15', '09:30', '09:40', '09:50', '10:00', '10:05', '10:10', '10:20', '10:30',
        '10:40', '10:50', '11:10', '11:30', '11:50', '12:00', '12:10', '12:20', '12:30', '12:40',
        '12:50', '13:10', '13:30', '13:40', '13:50', '14:10', '14:20', '14:30', '14:40', '14:50',
        '15:00', '15:10', '15:20', '15:30', '15:50', '16:00', '16:05', '16:10', '16:15', '16:20',
        '16:25', '16:30', '16:40', '16:50', '17:10', '17:30', '17:40', '17:50', '18:00', '18:05',
        '18:10', '18:20', '18:30', '18:50', '19:10', '19:30', '19:50', '20:16', '20:46', '21:25',
        '22:10',
      ],
      saturdayTimes: [
        '06:14', '06:51', '07:30', '07:50', '08:10', '08:30', '08:50', '09:10', '09:30', '09:50',
        '10:10', '10:30', '10:50', '11:10', '11:30', '11:50', '12:10', '12:30', '12:50', '13:10',
        '13:30', '13:50', '14:10', '14:30', '14:50', '15:10', '15:30', '15:50', '16:10', '16:30',
        '16:50', '17:10', '17:30', '17:50', '18:30', '19:10', '19:50', '20:30', '21:25', '22:10',
      ],
      holidayTimes: [
        '06:14', '06:51', '07:30', '07:50', '08:10', '08:30', '08:50', '09:10', '09:30', '09:50',
        '10:10', '10:30', '10:50', '11:10', '11:30', '11:50', '12:10', '12:30', '12:50', '13:10',
        '13:30', '13:50', '14:10', '14:30', '14:50', '15:10', '15:30', '15:50', '16:10', '16:30',
        '16:50', '17:10', '17:30', '17:50', '18:30', '19:10', '19:50', '20:30', '21:25', '22:10',
      ],
      returnTrip: {
        origin: '京都産大前（神山キャンパス）',
        destination: '北大路バスターミナル（地下鉄北大路駅）',
        serviceSummary: '京都市交通局公式時刻表準拠（京都産大前発 平日81本・土休日40本）',
        officialUrl: 'https://www2.city.kyoto.lg.jp/kotsu/busdia/hyperdia/47530001.htm',
        weekdayTimes: [
          '06:31', '06:56', '07:08', '07:20', '07:27', '07:34', '07:48', '07:55', '08:02', '08:09',
          '08:15', '08:22', '08:28', '08:35', '08:39', '08:43', '08:46', '08:49', '08:55', '09:09',
          '09:23', '09:35', '09:50', '10:00', '10:10', '10:20', '10:25', '10:30', '10:40', '10:50',
          '11:00', '11:10', '11:30', '11:50', '12:10', '12:20', '12:30', '12:40', '12:50', '13:00',
          '13:10', '13:30', '13:50', '14:00', '14:10', '14:30', '14:40', '14:50', '15:00', '15:10',
          '15:20', '15:30', '15:40', '15:50', '16:10', '16:20', '16:25', '16:30', '16:35', '16:40',
          '16:45', '16:50', '17:00', '17:10', '17:30', '17:50', '18:00', '18:10', '18:20', '18:25',
          '18:30', '18:40', '18:50', '19:08', '19:28', '19:48', '20:08', '20:34', '21:04', '21:43',
          '22:28',
        ],
        saturdayTimes: [
          '06:31', '07:08', '07:48', '08:08', '08:28', '08:50', '09:10', '09:30', '09:50', '10:10',
          '10:30', '10:50', '11:10', '11:30', '11:50', '12:10', '12:30', '12:50', '13:10', '13:30',
          '13:50', '14:10', '14:30', '14:50', '15:10', '15:30', '15:50', '16:10', '16:30', '16:50',
          '17:10', '17:30', '17:50', '18:10', '18:50', '19:28', '20:08', '20:48', '21:43', '22:28',
        ],
        holidayTimes: [
          '06:31', '07:08', '07:48', '08:08', '08:28', '08:50', '09:10', '09:30', '09:50', '10:10',
          '10:30', '10:50', '11:10', '11:30', '11:50', '12:10', '12:30', '12:50', '13:10', '13:30',
          '13:50', '14:10', '14:30', '14:50', '15:10', '15:30', '15:50', '16:10', '16:30', '16:50',
          '17:10', '17:30', '17:50', '18:10', '18:50', '19:28', '20:08', '20:48', '21:43', '22:28',
        ],
      },
    },
    {
      id: 'kyotosangyo_kokusai_40',
      campusTags: ['神山'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '国際会館駅前 ⇔ 京都産業大学前（京都バス 40系統）',
      origin: '地下鉄烏丸線 国際会館駅前',
      destination: '京都産業大学前',
      rideMinutes: 9,
      fareLabel: '京都バス路線運賃（IC対応）',
      serviceSummary: '高頻度運行（概ね5〜12分間隔・リアルタイム待合カメラ公開）',
      note: '地下鉄北大路駅からは京都市バス北3系統、上賀茂神社からは大学無料「上賀茂シャトル」（授業日運行・日祝原則運休）も利用可。',
      officialUrl: 'https://www.kyotobus.jp/sandai.html',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(7, 0, 10, 0, 8),
        buildIntervalTimes(10, 12, 17, 0, 12),
        buildIntervalTimes(17, 10, 22, 0, 10)
      ),
      saturdayTimes: buildIntervalTimes(7, 30, 21, 30, 15),
      holidayTimes: buildIntervalTimes(8, 0, 21, 0, 20),
      returnTrip: {
        origin: '京都産業大学前',
        destination: '地下鉄烏丸線 国際会館駅前',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(7, 0, 10, 0, 8),
            buildIntervalTimes(10, 12, 17, 0, 12),
            buildIntervalTimes(17, 10, 22, 0, 10)
          ),
          10
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 30, 21, 30, 15), 10),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 0, 21, 0, 20), 10),
      },
    },
    {
      id: 'kyotosangyo_kamigamo_shuttle',
      campusTags: ['神山'],
      routeKind: 'shuttle',
      scheduleAccuracy: 'estimated',
      routeName: '上賀茂神社 ⇔ 京都産業大学（上賀茂シャトル）',
      origin: '上賀茂神社前',
      destination: '京都産業大学（神山キャンパス）',
      rideMinutes: 10,
      fareLabel: '無料シャトルバス',
      serviceSummary: '授業日運行（約10〜15分間隔目安・日祝・休校日は原則運休）',
      note: '京都バス二軒茶屋シャトルとあわせて大学公式アクセスページで最新ダイヤ・バス待ち状況を確認できます。',
      officialUrl: 'https://www.kyoto-su.ac.jp/access/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(8, 0, 10, 30, 10),
        buildIntervalTimes(10, 45, 16, 45, 15),
        buildIntervalTimes(17, 0, 20, 0, 15)
      ),
      saturdayTimes: buildIntervalTimes(8, 15, 17, 45, 20),
      returnTrip: {
        origin: '京都産業大学（神山キャンパス）',
        destination: '上賀茂神社前',
        serviceSummary: '授業日運行（復路も約10〜15分間隔目安）',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(8, 0, 10, 30, 10),
            buildIntervalTimes(10, 45, 16, 45, 15),
            buildIntervalTimes(17, 0, 20, 0, 15)
          ),
          12
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 15, 17, 45, 20), 12),
      },
    },
  ],
  konan: [
    {
      id: 'konan_port_nishinomiya',
      campusTags: ['ポートアイランド', '西宮', '岡本'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '三宮・神戸駅南口 ⇔ ポーアイキャンパス（神姫バス）/ JR西宮駅便',
      origin: '三宮駅周辺 / 神戸駅南口 / JR西宮駅',
      destination: 'ポーアイキャンパス / 西宮キャンパス',
      rideMinutes: 15,
      fareLabel: '神姫・阪神/神戸市バス路線運賃',
      serviceSummary: '平日・土休日運行（約20〜30分間隔・岡本徒歩10分/西宮北口徒歩3分）',
      note: '岡本・西宮北口は鉄道駅徒歩が中心。ポートアイランドへは三宮・神戸方面からの神姫バス「ポーアイキャンパス」停車便が利用できます。',
      officialUrl: 'https://www.shinkibus.co.jp/',
      weekdayTimes: buildIntervalTimes(7, 30, 21, 0, 25),
      saturdayTimes: buildIntervalTimes(8, 0, 20, 30, 30),
      holidayTimes: buildIntervalTimes(8, 30, 20, 0, 35),
      returnTrip: {
        origin: 'ポーアイキャンパス / 西宮キャンパス',
        destination: '三宮駅 / 神戸駅南口 / JR西宮駅',
        weekdayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 30, 21, 0, 25), 16),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 0, 20, 30, 30), 16),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 30, 20, 0, 35), 16),
      },
    },
  ],
  meijigakuin: [
    {
      id: 'meijigakuin_totsuka_enoden',
      campusTags: ['横浜'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: 'JR戸塚駅東口 ⇔ 明治学院大学正門・南門（江ノ電バス 急行・各停）',
      origin: '戸塚駅東口（ラピス2専用レーン急行 / 8番のりば各停）',
      destination: '明治学院大学正門 / 南門（横浜キャンパス）',
      rideMinutes: 10,
      fareLabel: '江ノ電バス路線運賃（ICカード対応）',
      serviceSummary: '平日授業期 急行2〜5分間隔（8:02〜8:55等）＋各停12〜15分間隔',
      note: '急行は平日授業期間のみの専用レーン発着。各停・平島行は東口8番のりば（約12分）。本郷台駅発着便もあります。',
      officialUrl: 'https://www.meijigakuin.ac.jp/access/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(6, 30, 7, 50, 15),
        buildIntervalTimes(8, 2, 8, 55, 4),
        buildIntervalTimes(9, 10, 9, 55, 15),
        buildIntervalTimes(10, 0, 10, 56, 4),
        buildIntervalTimes(11, 10, 15, 0, 15),
        buildIntervalTimes(15, 10, 15, 45, 5),
        buildIntervalTimes(16, 0, 16, 50, 15),
        buildIntervalTimes(17, 0, 17, 55, 5),
        buildIntervalTimes(18, 10, 22, 0, 15)
      ),
      saturdayTimes: buildIntervalTimes(7, 0, 21, 30, 18),
      holidayTimes: buildIntervalTimes(7, 30, 21, 0, 20),
      returnTrip: {
        origin: '明治学院大学正門 / 南門（横浜キャンパス）',
        destination: 'JR戸塚駅東口',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(6, 30, 7, 50, 15),
            buildIntervalTimes(8, 2, 8, 55, 4),
            buildIntervalTimes(9, 10, 9, 55, 15),
            buildIntervalTimes(10, 0, 10, 56, 4),
            buildIntervalTimes(11, 10, 15, 0, 15),
            buildIntervalTimes(15, 10, 15, 45, 5),
            buildIntervalTimes(16, 0, 16, 50, 15),
            buildIntervalTimes(17, 0, 17, 55, 5),
            buildIntervalTimes(18, 10, 22, 0, 15)
          ),
          12
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 0, 21, 30, 18), 12),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 30, 21, 0, 20), 12),
      },
    },
    {
      id: 'meijigakuin_shirokane_shina93',
      campusTags: ['白金'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '品川駅高輪口・目黒駅東口 ⇔ 明治学院前（都営バス 品93）',
      origin: '品川駅高輪口 / 目黒駅東口',
      destination: '明治学院前（白金キャンパス）',
      rideMinutes: 6,
      fareLabel: '都営バス ¥210（白金台・白金高輪駅から徒歩7分）',
      serviceSummary: '平日・土休日運行（品93 高頻度 約8〜12分間隔・都バス接近対応）',
      note: '白金台駅・白金高輪駅・高輪台駅から徒歩7分のほか、品川駅・目黒駅から都営バス品93系統がキャンパス正面に停車します。',
      officialUrl: 'https://tobus.jp/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(6, 30, 9, 45, 8),
        buildIntervalTimes(10, 0, 17, 0, 12),
        buildIntervalTimes(17, 10, 22, 30, 10)
      ),
      saturdayTimes: buildIntervalTimes(7, 0, 22, 0, 12),
      holidayTimes: buildIntervalTimes(7, 30, 21, 30, 15),
      returnTrip: {
        origin: '明治学院前（白金キャンパス）',
        destination: '品川駅高輪口 / 目黒駅東口',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(6, 30, 9, 45, 8),
            buildIntervalTimes(10, 0, 17, 0, 12),
            buildIntervalTimes(17, 10, 22, 30, 10)
          ),
          8
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 0, 22, 0, 12), 8),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 30, 21, 30, 15), 8),
      },
    },
  ],
  teikyo: [
    {
      id: 'teikyo_hachioji_keio',
      campusTags: ['八王子'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '高幡不動・聖蹟桜ヶ丘・多摩センター ⇔ 帝京大学構内（京王バス）',
      origin: '高幡不動駅5番(高23) / 聖蹟桜ヶ丘駅2番(桜87) / 多摩センター4番(多16)',
      destination: '帝京大学構内（八王子キャンパス）',
      rideMinutes: 14,
      fareLabel: '京王バス路線運賃（直行・各停あり）',
      serviceSummary: '授業日 08:00〜21:00頃運行（朝8〜12分・日中15〜25分間隔目安）',
      note: '高23（直行約11分）、桜87（直行約15分）、多16（直行約14分）。多摩モノレール大塚・帝京大学駅からは徒歩約15分です。',
      officialUrl: 'https://www.bus-navi.com/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(7, 50, 9, 50, 10),
        buildIntervalTimes(10, 10, 17, 0, 20),
        buildIntervalTimes(17, 15, 21, 0, 15)
      ),
      saturdayTimes: buildIntervalTimes(8, 15, 19, 45, 25),
      holidayTimes: buildIntervalTimes(8, 30, 19, 0, 35),
      returnTrip: {
        origin: '帝京大学構内（八王子キャンパス）',
        destination: '高幡不動駅 / 聖蹟桜ヶ丘駅 / 多摩センター駅',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(7, 50, 9, 50, 10),
            buildIntervalTimes(10, 10, 17, 0, 20),
            buildIntervalTimes(17, 15, 21, 0, 15)
          ),
          15
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 15, 19, 45, 25), 15),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 30, 19, 0, 35), 15),
      },
    },
    {
      id: 'teikyo_itabashi_kokusai',
      campusTags: ['板橋', '霞ヶ関'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '王子駅・板橋駅・赤羽駅 ⇔ 帝京大学病院（国際興業バス 王22等）',
      origin: '王子駅（6・7番）/ JR板橋駅 / 赤羽駅西口',
      destination: '帝京大学病院 / 帝京大学病院正面（板橋キャンパス）',
      rideMinutes: 12,
      fareLabel: '国際興業バス路線運賃（JR十条駅から徒歩10〜12分）',
      serviceSummary: '平日・土休日運行（約12〜15分間隔・十条駅徒歩10〜12分）',
      note: 'JR十条駅から徒歩10〜12分のほか、王子駅6番（板橋駅行約10分）・7番（赤羽駅西口行約15分）が利用できます。',
      officialUrl: 'https://www.teikyo-u.ac.jp/campus/access',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(6, 30, 9, 45, 12),
        buildIntervalTimes(10, 0, 17, 0, 15),
        buildIntervalTimes(17, 12, 22, 0, 12)
      ),
      saturdayTimes: buildIntervalTimes(7, 0, 21, 30, 15),
      holidayTimes: buildIntervalTimes(7, 30, 21, 0, 20),
      returnTrip: {
        origin: '帝京大学病院 / 帝京大学病院正面',
        destination: '王子駅 / JR板橋駅 / 赤羽駅西口',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(6, 30, 9, 45, 12),
            buildIntervalTimes(10, 0, 17, 0, 15),
            buildIntervalTimes(17, 12, 22, 0, 12)
          ),
          12
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 0, 21, 30, 15), 12),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 30, 21, 0, 20), 12),
      },
    },
  ],
  fukuoka: [
    {
      id: 'fukuoka_nanakuma_nishitetsu',
      campusTags: ['七隈'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '天神・博多駅・薬院駅 ⇔ 福大前・福大正門前（西鉄バス 12/16/114/140）',
      origin: '天神協和ビル前 / 博多バスターミナル / 薬院駅',
      destination: '福大前 / 福大正門前 / 福大薬学部前',
      rideMinutes: 30,
      fareLabel: '西鉄バス路線運賃（エコルライナー快速あり）',
      serviceSummary: '平日・土休日運行（12/16/140 合算5〜10分間隔・始発06時台〜終発22:30頃）',
      note: '平日運行の快速エコルライナー（天神約25分・博多約35分）ほか、12・16・114・140番系統が各正門・病院前に停車します。',
      officialUrl: 'https://www.nishitetsu.jp/bus/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(6, 0, 9, 45, 8),
        buildIntervalTimes(10, 0, 17, 0, 10),
        buildIntervalTimes(17, 10, 22, 30, 10)
      ),
      saturdayTimes: buildIntervalTimes(6, 15, 22, 15, 15),
      holidayTimes: buildIntervalTimes(6, 30, 22, 0, 15),
      returnTrip: {
        origin: '福大前 / 福大正門前 / 福大薬学部前',
        destination: '天神 / 博多バスターミナル / 薬院駅',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(6, 0, 9, 45, 8),
            buildIntervalTimes(10, 0, 17, 0, 10),
            buildIntervalTimes(17, 10, 22, 30, 10)
          ),
          30
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(6, 15, 22, 15, 15), 30),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(6, 30, 22, 0, 15), 30),
      },
    },
  ],
  chibatech: [
    {
      id: 'chibatech_shinnarashino_keisei',
      campusTags: ['新習志野', '津田沼', 'スカイツリー'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: 'JR津田沼駅南口 ⇔ 千葉工業大学入口（京成バス 新習志野駅行）',
      origin: 'JR総武線 津田沼駅南口（7番のりば）',
      destination: '千葉工業大学入口（新習志野徒歩5分）/ スカイツリー押上直結',
      rideMinutes: 15,
      fareLabel: '京成バス路線運賃',
      serviceSummary: '平日・土休日運行（朝7〜10分・日中10〜15分間隔・終発22時台）',
      note: '津田沼はJR津田沼駅直近、新習志野は新習志野駅徒歩6分または津田沼駅南口7番発京成バス利用。',
      officialUrl: 'https://www.keiseibus.co.jp/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(6, 20, 9, 40, 10),
        buildIntervalTimes(9, 55, 17, 0, 15),
        buildIntervalTimes(17, 12, 22, 12, 12)
      ),
      saturdayTimes: buildIntervalTimes(6, 40, 21, 40, 15),
      holidayTimes: buildIntervalTimes(7, 0, 21, 20, 20),
      returnTrip: {
        origin: '千葉工業大学入口（新習志野）',
        destination: 'JR津田沼駅南口',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(6, 20, 9, 40, 10),
            buildIntervalTimes(9, 55, 17, 0, 15),
            buildIntervalTimes(17, 12, 22, 12, 12)
          ),
          15
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(6, 40, 21, 40, 15), 15),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 0, 21, 20, 20), 15),
      },
    },
  ],
  gakushuin: [
    {
      id: 'gakushuin_mejiro_ike86',
      campusTags: ['目白'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '池袋駅・渋谷駅 ⇔ 学習院下（都営バス 池86 / JR目白駅徒歩30秒）',
      origin: '池袋駅東口 / 渋谷駅東口',
      destination: '学習院下（都営バス・都電荒川線）',
      rideMinutes: 12,
      fareLabel: '都営バス ¥210（目白駅徒歩30秒）',
      serviceSummary: '平日・土休日運行（池86 約10〜12分間隔・JR目白駅徒歩30秒）',
      note: 'JR山手線「目白駅」から徒歩約30秒。副都心線「雑司が谷駅」徒歩7分・都営バス池86系統「学習院下」も利用できます。',
      officialUrl: 'https://tobus.jp/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(6, 45, 9, 45, 10),
        buildIntervalTimes(10, 0, 17, 0, 12),
        buildIntervalTimes(17, 12, 22, 0, 10)
      ),
      saturdayTimes: buildIntervalTimes(7, 15, 21, 30, 15),
      holidayTimes: buildIntervalTimes(7, 30, 21, 0, 15),
      returnTrip: {
        origin: '学習院下（都営バス・目白）',
        destination: '池袋駅東口 / 渋谷駅東口',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(6, 45, 9, 45, 10),
            buildIntervalTimes(10, 0, 17, 0, 12),
            buildIntervalTimes(17, 12, 22, 0, 10)
          ),
          12
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 15, 21, 30, 15), 12),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 30, 21, 0, 15), 12),
      },
    },
  ],
  kokugakuin: [
    {
      id: 'kokugakuin_shibuya_gaku03',
      campusTags: ['渋谷', 'たまプラーザ'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '渋谷駅東口 ⇔ 国学院大学前・東四丁目（都営バス 学03）',
      origin: '渋谷駅東口バスターミナル（54番のりば）',
      destination: '国学院大学前 / 東四丁目（渋谷）/ たまプラーザ駅徒歩5分',
      rideMinutes: 10,
      fareLabel: '都営バス ¥180（たまプラーザは南口徒歩5分）',
      serviceSummary: '日赤医療センター行 高頻度運行（朝5〜10分・日中10〜15分間隔）',
      note: '渋谷駅・表参道駅から徒歩約10〜13分のほか、渋谷駅東口54番のりば「学03系統」が正門前を通ります。',
      officialUrl: 'https://tobus.jp/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(6, 50, 9, 45, 7),
        buildIntervalTimes(10, 0, 17, 0, 12),
        buildIntervalTimes(17, 10, 22, 0, 10)
      ),
      saturdayTimes: buildIntervalTimes(7, 15, 21, 30, 12),
      holidayTimes: buildIntervalTimes(7, 30, 21, 0, 15),
      returnTrip: {
        origin: '国学院大学前 / 東四丁目（渋谷）',
        destination: '渋谷駅東口バスターミナル',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(6, 50, 9, 45, 7),
            buildIntervalTimes(10, 0, 17, 0, 12),
            buildIntervalTimes(17, 10, 22, 0, 10)
          ),
          10
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 15, 21, 30, 12), 10),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 30, 21, 0, 15), 10),
      },
    },
  ],
  seikei: [
    {
      id: 'seikei_kichijoji_kanto',
      campusTags: ['吉祥寺'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '吉祥寺駅北口 ⇔ 成蹊学園前（関東バス 吉50〜54・73・75系統）',
      origin: '吉祥寺駅北口（1番・2番のりば）',
      destination: '成蹊学園前（正門前）',
      rideMinutes: 5,
      fareLabel: '関東バス ¥230目安（吉祥寺駅徒歩約15分）',
      serviceSummary: '1・2番のりば合流 高頻度運行（朝夕5〜8分・日中8〜12分間隔目安）',
      note: '1番のりば吉73/75系統、2番のりば吉50〜54系統がいずれも「成蹊学園前」に停車します。',
      officialUrl: 'https://www.kantobus.co.jp/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(6, 40, 9, 45, 7),
        buildIntervalTimes(10, 0, 17, 0, 10),
        buildIntervalTimes(17, 10, 22, 10, 8)
      ),
      saturdayTimes: buildIntervalTimes(7, 0, 22, 0, 12),
      holidayTimes: buildIntervalTimes(7, 30, 21, 30, 15),
      returnTrip: {
        origin: '成蹊学園前（正門前）',
        destination: '吉祥寺駅北口',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(6, 40, 9, 45, 7),
            buildIntervalTimes(10, 0, 17, 0, 10),
            buildIntervalTimes(17, 10, 22, 10, 8)
          ),
          6
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 0, 22, 0, 12), 6),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 30, 21, 30, 15), 6),
      },
    },
  ],
  shibaura: [
    {
      id: 'shibaura_omiya_toyosu_shuttle',
      campusTags: ['大宮', '豊洲'],
      routeKind: 'shuttle',
      scheduleAccuracy: 'official',
      routeName: '大宮キャンパス ⇔ 豊洲キャンパス 無料シャトルバス',
      origin: '大宮（学バスロータリー）',
      destination: '豊洲キャンパス（構内駐車場）',
      rideMinutes: 90,
      fareLabel: '無料（先着50名・事前申込不要）',
      serviceSummary: '授業期間中の月・水・金運行（祝休講日は運休）',
      note: '大宮発は月水金 13:00 発（約90分着）。復路（豊洲発）は月水 17:05 / 金曜 15:15 発です。',
      officialUrl: 'https://www.shibaura-it.ac.jp/access/',
      weekdayTimes: ['13:00'],
      saturdayTimes: [],
      returnTrip: {
        origin: '豊洲キャンパス（構内駐車場）',
        destination: '大宮キャンパス（学バスロータリー）',
        serviceSummary: '月・水は17:05発 / 金曜のみ15:15発（授業期間運行）',
        weekdayTimes: ['15:15', '17:05'],
        saturdayTimes: [],
      },
    },
    {
      id: 'shibaura_higashiomiya_bus',
      campusTags: ['大宮'],
      routeKind: 'shuttle',
      scheduleAccuracy: 'estimated',
      routeName: 'JR東大宮駅東口 / 岩槻駅 ⇔ 大宮キャンパス（無料スクールバス）',
      origin: 'JR宇都宮線 東大宮駅東口 / 東武 岩槻駅',
      destination: '芝浦工業大学 大宮キャンパス',
      rideMinutes: 5,
      fareLabel: '無料（大学公式カレンダー運行）',
      serviceSummary: '授業日 07:52〜21:50頃運行（朝夕5〜10分・日中10〜20分・土曜08:20〜18:00）',
      note: '東大宮駅東口から約5分（徒歩約20分）、岩槻駅からは約20分。時期別の詳細時刻表PDFは大学アクセスページで公開。',
      officialUrl: 'https://www.shibaura-it.ac.jp/access/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(7, 52, 10, 0, 8),
        buildIntervalTimes(10, 15, 16, 30, 15),
        buildIntervalTimes(16, 40, 21, 50, 10)
      ),
      saturdayTimes: buildIntervalTimes(8, 20, 18, 0, 25),
      returnTrip: {
        origin: '芝浦工業大学 大宮キャンパス',
        destination: 'JR東大宮駅東口 / 岩槻駅',
        serviceSummary: '授業日 終バス21:50頃まで運行（東大宮駅行き中心）',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(7, 52, 10, 0, 8),
            buildIntervalTimes(10, 15, 16, 30, 15),
            buildIntervalTimes(16, 40, 21, 50, 10)
          ),
          8
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 20, 18, 0, 25), 8),
      },
    },
  ],
  meijo: [
    {
      id: 'meijo_tenpaku_dome_shuttle',
      campusTags: ['天白', 'ナゴヤドーム前', '八事'],
      routeKind: 'shuttle',
      scheduleAccuracy: 'official',
      routeName: '天白キャンパス ⇔ ナゴヤドーム前 無料シャトルバス',
      origin: '天白キャンパス（研究実験棟III付近）',
      destination: 'ナゴヤドーム前キャンパス（北館横駐車場）',
      rideMinutes: 40,
      fareLabel: '無料（学生証・職員証提示）',
      serviceSummary: '講義期間中の月〜金運行（八事は名城線・鶴舞線八事駅徒歩5〜6分）',
      note: '補講・試験期間は特別ダイヤまたは運休。八事キャンパスへは地下鉄名城線・鶴舞線「八事駅」6番出口徒歩約5〜6分です。',
      officialUrl: 'https://www.meijo-u.ac.jp/about/campus/',
      weekdayTimes: ['08:20', '10:00', '12:25', '14:00', '15:40', '17:20'],
      saturdayTimes: [],
      returnTrip: {
        origin: 'ナゴヤドーム前キャンパス（北館横駐車場）',
        destination: '天白キャンパス（研究実験棟III付近）',
        serviceSummary: '講義期間中の月〜金 復路運行（所要約40分）',
        weekdayTimes: ['10:55', '13:00', '14:30', '15:15', '18:15'],
        saturdayTimes: [],
      },
    },
  ],
  chukyo: [
    {
      id: 'chukyo_toyota_josui_shuttle',
      campusTags: ['豊田'],
      routeKind: 'shuttle',
      scheduleAccuracy: 'estimated',
      routeName: '名鉄浄水駅 ⇔ 中京大学豊田キャンパス（無料スクールバス）',
      origin: '名鉄豊田線 浄水駅',
      destination: '中京大学 豊田キャンパス',
      rideMinutes: 15,
      fareLabel: '無料（本学学生・教職員向け）',
      serviceSummary: '平日講義日 約70本/日（朝5〜10分・日中15分間隔・公式A/Bダイヤ表公開）',
      note: '名鉄豊田線「浄水駅」発着ダイヤに接続（復路直行約14分）。名古屋⇔豊田キャンパス連絡バスも学生支援ページで案内されています。',
      officialUrl: 'https://www.chukyo-u.ac.jp/information/facility/g2.html',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(8, 0, 10, 30, 8),
        buildIntervalTimes(10, 45, 17, 0, 15),
        buildIntervalTimes(17, 15, 21, 0, 15)
      ),
      saturdayTimes: buildIntervalTimes(8, 30, 17, 30, 25),
      returnTrip: {
        origin: '中京大学 豊田キャンパス',
        destination: '名鉄豊田線 浄水駅（直行）',
        serviceSummary: '平日講義日 電車接続運行（所要約14分）',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(8, 0, 10, 30, 8),
            buildIntervalTimes(10, 45, 17, 0, 15),
            buildIntervalTimes(17, 15, 21, 0, 15)
          ),
          15
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 30, 17, 30, 25), 15),
      },
    },
    {
      id: 'chukyo_nagoya_yagoto_access',
      campusTags: ['名古屋'],
      routeKind: 'station_walk',
      routeName: '地下鉄八事駅5番出口直結（名古屋キャンパス）/ 市バス八事',
      origin: '地下鉄名城線・鶴舞線 八事駅',
      destination: '中京大学 名古屋キャンパス',
      rideMinutes: 1,
      fareLabel: '八事駅5番出口直結',
      serviceSummary: '豊田キャンパス間連絡バス・地下鉄直通でアクセス可能',
      note: '名古屋キャンパスは地下鉄八事駅5番出口すぐ（直結）。豊田キャンパスへは地下鉄鶴舞線直通名鉄豊田線「浄水駅」経由です。',
      officialUrl: 'https://www.chukyo-u.ac.jp/',
      weekdayTimes: [],
      saturdayTimes: [],
    },
  ],
  tohokugakuin: [
    {
      id: 'tohokugakuin_izumi_miyakou',
      campusTags: ['五橋', '土樋'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '泉中央駅 ⇔ 東北学院大学泉 / 五橋駅（宮城交通・仙台市営バス）',
      origin: '地下鉄南北線 泉中央駅（4番のりば）/ 仙台駅',
      destination: '東北学院大学泉キャンパス正門前 / 五橋駅',
      rideMinutes: 10,
      fareLabel: '宮城交通・仙台市営バス路線運賃',
      serviceSummary: '五橋・土樋は地下鉄直結 / 泉キャンパス行き約15〜25分間隔',
      note: '都心部の五橋・土樋は地下鉄南北線利用が基本。泉キャンパスへは泉中央駅4番のりばより宮城交通バスで約10分、「どこバス仙台」対応。',
      officialUrl: 'https://www.tohoku-gakuin.ac.jp/access/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(7, 15, 9, 45, 15),
        buildIntervalTimes(10, 0, 17, 0, 25),
        buildIntervalTimes(17, 20, 21, 20, 20)
      ),
      saturdayTimes: buildIntervalTimes(7, 45, 20, 30, 30),
      holidayTimes: buildIntervalTimes(8, 15, 20, 0, 35),
      returnTrip: {
        origin: '東北学院大学泉キャンパス正門前 / 五橋駅',
        destination: '泉中央駅 / 仙台駅',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(7, 15, 9, 45, 15),
            buildIntervalTimes(10, 0, 17, 0, 25),
            buildIntervalTimes(17, 20, 21, 20, 20)
          ),
          12
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 45, 20, 30, 30), 12),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 15, 20, 0, 35), 12),
      },
    },
  ],
  kagoshima: [
    {
      id: 'kagoshima_sakuragaoka_bus',
      campusTags: ['郡元', '桜ヶ丘', '下荒田'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '鹿児島中央駅・法文学部前 ⇔ 大学病院前（市営18 / 鹿児島交通14・19）',
      origin: '鹿児島中央駅 / 法文学部前（郡元）/ 脇田・宇宿方面',
      destination: '大学病院前 / 歯学部前（桜ヶ丘）',
      rideMinutes: 20,
      fareLabel: '市営・鹿児島交通路線運賃',
      serviceSummary: '平日・土休日運行（18/19番線合算 約15〜25分間隔目安）',
      note: '郡元・下荒田は市電利用可。桜ヶ丘（鹿大病院）へは市営18番線「大学病院線」や鹿児島交通14・17・18・19番線が運行します。',
      officialUrl: 'https://www.kagoshima-u.ac.jp/about/access.html',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(6, 45, 9, 45, 15),
        buildIntervalTimes(10, 5, 17, 5, 20),
        buildIntervalTimes(17, 25, 21, 25, 20)
      ),
      saturdayTimes: buildIntervalTimes(7, 15, 20, 45, 25),
      holidayTimes: buildIntervalTimes(7, 45, 20, 15, 30),
      returnTrip: {
        origin: '大学病院前 / 歯学部前（桜ヶ丘）',
        destination: '法文学部前（郡元）/ 鹿児島中央駅',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(6, 45, 9, 45, 15),
            buildIntervalTimes(10, 5, 17, 5, 20),
            buildIntervalTimes(17, 25, 21, 25, 20)
          ),
          20
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 15, 20, 45, 25), 20),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 45, 20, 15, 30), 20),
      },
    },
  ],
  tus: [
    {
      id: 'tus_katsushika_keisei',
      campusTags: ['葛飾', '野田', '神楽坂'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '金町駅発着 京成バス / 野田・神楽坂 駅徒歩アクセス',
      origin: '金町駅（京成バス）/ 運河駅（徒歩5分）/ 飯田橋駅（徒歩5分）',
      destination: '葛飾・野田・神楽坂 各キャンパス周辺',
      rideMinutes: 8,
      fareLabel: '京成バス路線運賃（各キャンパスとも駅徒歩5〜8分）',
      serviceSummary: '金町発京成バス約12〜20分間隔（各キャンパスとも最寄り駅徒歩5〜8分）',
      note: '神楽坂（飯田橋徒歩5分）・葛飾（金町駅徒歩8分）・野田（運河駅徒歩5分）。野田市「まめバス」には「東京理科大学」停留所があります。',
      officialUrl: 'https://www.tus.ac.jp/access/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(6, 45, 9, 45, 12),
        buildIntervalTimes(10, 0, 17, 0, 20),
        buildIntervalTimes(17, 15, 22, 0, 15)
      ),
      saturdayTimes: buildIntervalTimes(7, 15, 21, 30, 20),
      holidayTimes: buildIntervalTimes(7, 45, 21, 0, 25),
      returnTrip: {
        origin: '葛飾・野田・神楽坂 各キャンパス周辺',
        destination: '金町駅 / 運河駅 / 飯田橋駅',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(6, 45, 9, 45, 12),
            buildIntervalTimes(10, 0, 17, 0, 20),
            buildIntervalTimes(17, 15, 22, 0, 15)
          ),
          10
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 15, 21, 30, 20), 10),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 45, 21, 0, 25), 10),
      },
    },
  ],
  toyo: [
    {
      id: 'toyo_hakusan_akabanedai_bus',
      campusTags: ['白山', '赤羽台', '朝霞', '川越'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '巣鴨・御茶ノ水 ⇔ 東洋大学前（都営 茶51・東43）/ 赤羽台三丁目（国際興業）',
      origin: '巣鴨駅南口 / 西日暮里駅 / 赤羽駅西口',
      destination: '東洋大学前（白山）/ 赤羽台三丁目（赤羽台）',
      rideMinutes: 10,
      fareLabel: '都営・国際興業バス路線運賃',
      serviceSummary: '都営茶51・東43 / 国際興業バス 約12〜20分間隔運行',
      note: '白山は都営バス茶51・東43系統、赤羽台はJR赤羽駅徒歩8分＋国際興業バス。朝霞（朝霞台駅徒歩10分）・川越（鶴ヶ島駅徒歩10分）は鉄道徒歩が基本です。',
      officialUrl: 'https://www.toyo.ac.jp/about/introducing/access/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(6, 40, 9, 40, 12),
        buildIntervalTimes(10, 0, 17, 0, 18),
        buildIntervalTimes(17, 15, 22, 0, 15)
      ),
      saturdayTimes: buildIntervalTimes(7, 0, 21, 30, 20),
      holidayTimes: buildIntervalTimes(7, 30, 21, 0, 20),
      returnTrip: {
        origin: '東洋大学前（白山）/ 赤羽台三丁目（赤羽台）',
        destination: '巣鴨駅 / 御茶ノ水駅 / 赤羽駅西口',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(6, 40, 9, 40, 12),
            buildIntervalTimes(10, 0, 17, 0, 18),
            buildIntervalTimes(17, 15, 22, 0, 15)
          ),
          10
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 0, 21, 30, 20), 10),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 30, 21, 0, 20), 10),
      },
    },
  ],
  kumamoto: [
    {
      id: 'kumamoto_kurokami_sanko',
      campusTags: ['黒髪'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '熊本駅・桜町BT ⇔ 熊本大学前・子飼橋（産交 E2/E3・熊本都市バス）',
      origin: 'JR熊本駅（2番）/ 桜町BT（16番）/ 上熊本駅（1番）',
      destination: '熊本大学前（黒髪）/ 子飼橋（徒歩10分）',
      rideMinutes: 20,
      fareLabel: '産交・熊本都市バス路線運賃（くまモンのIC対応）',
      serviceSummary: '平日・土休日運行（E2/E3合算 朝夕5〜10分・日中10〜15分間隔）',
      note: '産交バスE2/E3系統が「熊本大学前」に直通。上熊本駅からは熊本都市バス「第一環状線・昭和町線」で「子飼橋」下車（徒歩10分）。',
      officialUrl: 'https://www.kumamoto-u.ac.jp/campusjouhou/access',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(6, 20, 9, 40, 8),
        buildIntervalTimes(9, 55, 17, 5, 12),
        buildIntervalTimes(17, 15, 22, 0, 10)
      ),
      saturdayTimes: buildIntervalTimes(6, 45, 21, 30, 15),
      holidayTimes: buildIntervalTimes(7, 15, 21, 0, 18),
      returnTrip: {
        origin: '熊本大学前（黒髪）',
        destination: '桜町バスターミナル / JR熊本駅',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(6, 20, 9, 40, 8),
            buildIntervalTimes(9, 55, 17, 5, 12),
            buildIntervalTimes(17, 15, 22, 0, 10)
          ),
          20
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(6, 45, 21, 30, 15), 20),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 15, 21, 0, 18), 20),
      },
    },
    {
      id: 'kumamoto_honjo_toshibus',
      campusTags: ['本荘'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '熊本駅・桜町BT ⇔ 大学病院前（熊本都市バス・熊本バス）',
      origin: 'JR熊本駅（6番）/ 桜町バスターミナル（2番）',
      destination: '大学病院前（本荘キャンパス）',
      rideMinutes: 15,
      fareLabel: '熊本都市バス・熊本バス路線運賃',
      serviceSummary: '平日・土休日運行（第一環状線等 約15〜20分間隔）',
      note: '医学部・附属病院のある本荘キャンパス正面「大学病院前」に停車します（市電・味噌天神前電停からもアクセス可能）。',
      officialUrl: 'https://www.kumamoto-toshibus.co.jp/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(6, 30, 9, 45, 15),
        buildIntervalTimes(10, 0, 17, 0, 20),
        buildIntervalTimes(17, 15, 21, 30, 15)
      ),
      saturdayTimes: buildIntervalTimes(7, 0, 21, 0, 20),
      holidayTimes: buildIntervalTimes(7, 30, 20, 30, 25),
      returnTrip: {
        origin: '大学病院前（本荘キャンパス）',
        destination: '桜町バスターミナル / JR熊本駅',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(6, 30, 9, 45, 15),
            buildIntervalTimes(10, 0, 17, 0, 20),
            buildIntervalTimes(17, 15, 21, 30, 15)
          ),
          15
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 0, 21, 0, 20), 15),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 30, 20, 30, 25), 15),
      },
    },
  ],
};
