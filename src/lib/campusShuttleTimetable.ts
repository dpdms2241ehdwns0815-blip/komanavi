import { getUniversityMeta } from '@/data/universities';
import { EXTRA_40_UNIVERSITY_BUS_ROUTES } from '@/data/universityBusRoutes40';

export type ShuttleDayType = 'weekday' | 'saturday' | 'holiday';
export type ShuttleDirection = 'outbound' | 'inbound';
export type ShuttleScheduleAccuracy = 'official' | 'estimated';

export interface ShuttleReturnTripSpec {
  origin?: string;
  destination?: string;
  serviceSummary?: string;
  note?: string;
  officialUrl?: string;
  weekdayTimes?: string[];
  saturdayTimes?: string[];
  holidayTimes?: string[];
}

export interface ShuttleRouteSchedule {
  id: string;
  campusTags: string[];
  routeKind?: 'shuttle' | 'public_bus' | 'station_walk';
  scheduleAccuracy?: ShuttleScheduleAccuracy;
  routeName: string;
  origin: string;
  destination: string;
  rideMinutes: number;
  serviceSummary?: string;
  note: string;
  fareLabel: string;
  officialUrl?: string;
  weekdayTimes: string[];
  saturdayTimes: string[];
  holidayTimes?: string[];
  returnTrip?: ShuttleReturnTripSpec;
}

export interface ShuttleDepartureItem {
  timeStr: string;
  arrivalTimeStr: string;
  waitMinutes: number;
}

export interface ShuttleRouteLiveState {
  route: ShuttleRouteSchedule;
  direction: ShuttleDirection;
  effectiveOrigin: string;
  effectiveDestination: string;
  effectiveServiceSummary?: string;
  effectiveNote: string;
  effectiveOfficialUrl?: string;
  effectiveWeekdayTimes: string[];
  effectiveSaturdayTimes: string[];
  effectiveHolidayTimes: string[];
  dayType: ShuttleDayType;
  scheduleLabel: string;
  nextDepartures: ShuttleDepartureItem[];
  isServiceEnded: boolean;
  remainingCount: number;
}

export function buildIntervalTimes(startHour: number, startMin: number, endHour: number, endMin: number, stepMin: number): string[] {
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

export function mergeSortedTimes(...groups: string[][]): string[] {
  const set = new Set<string>();
  for (const g of groups) {
    for (const t of g) set.add(t);
  }
  return Array.from(set).sort();
}

export function shiftTimesByMinutes(times: string[], offsetMinutes: number): string[] {
  const out: string[] = [];
  for (const t of times) {
    const mins = parseMinutes(t);
    if (mins < 0) continue;
    const shifted = mins + offsetMinutes;
    if (shifted < 0 || shifted >= 24 * 60) continue;
    const hh = String(Math.floor(shifted / 60)).padStart(2, '0');
    const mm = String(shifted % 60).padStart(2, '0');
    out.push(`${hh}:${mm}`);
  }
  return mergeSortedTimes(out);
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
      officialUrl: 'https://www.ritsumei.ac.jp/accessmap/',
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
      returnTrip: {
        origin: '立命館大学（BKC ロータリー）',
        destination: 'JR南草津駅',
        serviceSummary: 'BKC発・夕方下校帯は8〜12分間隔目安で運行',
        weekdayTimes: mergeSortedTimes(
          buildIntervalTimes(8, 5, 15, 50, 15),
          buildIntervalTimes(16, 5, 20, 45, 10),
          ['21:05', '21:30', '22:00']
        ),
        saturdayTimes: mergeSortedTimes(
          buildIntervalTimes(8, 30, 12, 30, 20),
          buildIntervalTimes(12, 50, 19, 30, 20)
        ),
        holidayTimes: buildIntervalTimes(9, 30, 17, 30, 40),
      },
    },
    {
      id: 'rits_kic_bkc_shuttle',
      campusTags: ['衣笠', 'BKC'],
      scheduleAccuracy: 'official',
      routeName: '衣笠 ⇔ BKC シャトルバス',
      origin: '衣笠キャンパス（正門前）',
      destination: 'BKC（プリズムハウス前）',
      rideMinutes: 55,
      fareLabel: '片道 ¥150〜¥300（回数券対応）',
      note: '学生は生協・証明書発行機で事前発券。長期休暇・試験日は特別ダイヤで運行されます。',
      officialUrl: 'https://www.ritsumei.ac.jp/accessmap/',
      weekdayTimes: ['07:55', '09:10', '10:50', '12:15', '13:15', '14:55', '16:35', '18:10', '19:45'],
      saturdayTimes: ['08:50', '10:50', '12:50', '14:55', '16:35'],
      returnTrip: {
        origin: 'BKC（プリズムハウス前）',
        destination: '衣笠キャンパス（正門前）',
        serviceSummary: '学期中の平日午後〜夜間中心に運行（公式運行表準拠）',
        weekdayTimes: ['15:00', '16:45', '18:30', '20:05'],
        saturdayTimes: [],
      },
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
      officialUrl: 'https://www.ritsumei.ac.jp/accessmap/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(7, 45, 9, 45, 8),
        buildIntervalTimes(10, 0, 17, 0, 12),
        buildIntervalTimes(17, 15, 21, 0, 15)
      ),
      saturdayTimes: buildIntervalTimes(8, 15, 20, 0, 15),
      holidayTimes: buildIntervalTimes(8, 30, 19, 30, 20),
      returnTrip: {
        origin: '衣笠校前（立命館大学前）',
        destination: '円町 / 西院 / 京都駅方面',
        weekdayTimes: mergeSortedTimes(
          buildIntervalTimes(8, 10, 16, 10, 12),
          buildIntervalTimes(16, 20, 21, 20, 10)
        ),
        saturdayTimes: buildIntervalTimes(8, 35, 20, 20, 15),
        holidayTimes: buildIntervalTimes(8, 50, 19, 50, 20),
      },
    },
    {
      id: 'rits_oic_keihan',
      campusTags: ['OIC'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '南茨木・JR茨木東口・宇野辺 ⇔ 立命館大学 OIC（京阪バス）',
      origin: '阪急南茨木駅 / JR茨木駅東口 / 宇野辺',
      destination: '立命館大学（岩倉公園前）',
      rideMinutes: 8,
      fareLabel: '京阪バス路線運賃（JR茨木徒歩5分）',
      serviceSummary: 'JR茨木駅徒歩5分・南茨木徒歩10分／京阪バス「岩倉公園前」停車',
      note: '徒歩通学が中心ですが、京阪バス「立命館大学（岩倉公園前）」および衣笠・BKC連絡シャトルも利用できます。',
      officialUrl: 'https://www.keihanbus.jp/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(7, 30, 9, 45, 15),
        buildIntervalTimes(10, 10, 17, 40, 30),
        buildIntervalTimes(18, 0, 21, 0, 20)
      ),
      saturdayTimes: buildIntervalTimes(8, 0, 20, 0, 30),
      holidayTimes: buildIntervalTimes(8, 30, 19, 30, 30),
      returnTrip: {
        origin: '立命館大学（岩倉公園前）',
        destination: 'JR茨木駅東口 / 阪急南茨木駅',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(7, 30, 9, 45, 15),
            buildIntervalTimes(10, 10, 17, 40, 30),
            buildIntervalTimes(18, 0, 21, 0, 20)
          ),
          10
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 0, 20, 0, 30), 10),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 30, 19, 30, 30), 10),
      },
    },
    {
      id: 'rits_suzaku_access',
      campusTags: ['朱雀'],
      routeKind: 'station_walk',
      routeName: '二条駅（JR・地下鉄東西線）徒歩2分 / 市バス 千本三条・朱雀',
      origin: 'JR・地下鉄 二条駅',
      destination: '立命館大学 朱雀キャンパス',
      rideMinutes: 2,
      fareLabel: '駅徒歩約2分（市バス202・206・46系統周辺）',
      serviceSummary: 'JR嵯峨野線・地下鉄東西線 二条駅目の前',
      note: '法科大学院・研究拠点。JR/地下鉄二条駅すぐの立地で、四条大宮・京都駅からは市バスも利用できます。',
      officialUrl: 'https://www.ritsumei.ac.jp/accessmap/',
      weekdayTimes: [],
      saturdayTimes: [],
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
      officialUrl: 'https://www.doshisha.ac.jp/information/campus/access/bus.html',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(8, 5, 10, 25, 8),
        buildIntervalTimes(10, 40, 17, 40, 15),
        buildIntervalTimes(18, 0, 20, 30, 20)
      ),
      saturdayTimes: buildIntervalTimes(8, 25, 17, 25, 25),
      returnTrip: {
        origin: '同志社大学正門',
        destination: '近鉄新田辺駅（西口）',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(8, 5, 10, 25, 8),
            buildIntervalTimes(10, 40, 17, 40, 15),
            buildIntervalTimes(18, 0, 20, 30, 20)
          ),
          15
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 25, 17, 25, 25), 15),
      },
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
      officialUrl: 'https://student-support.doshisha.ac.jp/gakse/page/page_id_13337.html',
      weekdayTimes: ['08:00', '10:00', '12:15', '14:20', '16:20', '18:10'],
      saturdayTimes: ['09:00', '12:30'],
      returnTrip: {
        origin: '京田辺キャンパス',
        destination: '今出川キャンパス',
        weekdayTimes: ['09:10', '11:15', '13:25', '15:30', '17:30', '19:15'],
        saturdayTimes: ['10:30', '14:00'],
      },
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
      officialUrl: 'https://www.kwansei.ac.jp/access/',
      weekdayTimes: ['07:45', '09:30', '11:20', '13:05', '14:55', '16:50', '18:30'],
      saturdayTimes: ['08:30', '11:30', '14:30'],
      returnTrip: {
        origin: '神戸三田キャンパス（KSC）',
        destination: '西宮上ケ原キャンパス',
        weekdayTimes: ['09:10', '10:50', '12:35', '14:25', '16:15', '18:05', '19:35'],
        saturdayTimes: ['10:00', '13:00', '16:00'],
      },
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
      officialUrl: 'https://www.shinkibus.co.jp/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(8, 5, 10, 15, 10),
        buildIntervalTimes(10, 30, 18, 30, 20)
      ),
      saturdayTimes: buildIntervalTimes(8, 30, 17, 0, 30),
      returnTrip: {
        origin: '関西学院大学（KSC）',
        destination: 'JR新三田駅',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(8, 5, 10, 15, 10),
            buildIntervalTimes(10, 30, 18, 30, 20)
          ),
          20
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 30, 17, 0, 30), 20),
      },
    },
    {
      id: 'kwangaku_uegahara_seiwa_hankyu',
      campusTags: ['西宮上ケ原', '西宮聖和', '大阪梅田'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '阪急甲東園・JR西宮駅 ⇔ 関西学院前（阪急バス）',
      origin: '阪急甲東園駅（1・2番）/ JR西宮駅（1番）',
      destination: '関西学院前（西宮上ケ原・西宮聖和徒歩圏）',
      rideMinutes: 5,
      fareLabel: '阪急バス路線運賃（甲東園駅徒歩12分）',
      serviceSummary: '甲東園駅から約5分 / JR西宮駅から約15〜18分（大阪梅田はアプローズ内）',
      note: '西宮聖和キャンパスは門戸厄神駅・上ケ原徒歩圏。大阪梅田キャンパス（KGハブスクエア）は阪急大阪梅田駅すぐです。',
      officialUrl: 'https://www.kwansei.ac.jp/access/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(7, 30, 9, 45, 10),
        buildIntervalTimes(10, 0, 17, 0, 15),
        buildIntervalTimes(17, 12, 21, 30, 12)
      ),
      saturdayTimes: buildIntervalTimes(7, 45, 21, 0, 20),
      holidayTimes: buildIntervalTimes(8, 15, 20, 30, 20),
      returnTrip: {
        origin: '関西学院前（西宮上ケ原）',
        destination: '阪急甲東園駅 / JR西宮駅',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(7, 30, 9, 45, 10),
            buildIntervalTimes(10, 0, 17, 0, 15),
            buildIntervalTimes(17, 12, 21, 30, 12)
          ),
          10
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 45, 21, 0, 20), 10),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 15, 20, 30, 20), 10),
      },
    },
  ],
  kansai: [
    {
      id: 'kansai_takatsuki_bus',
      campusTags: ['高槻'],
      routeKind: 'public_bus',
      routeName: 'JR高槻駅北 ⇔ 関大高槻キャンパス（京阪バス）',
      origin: 'JR高槻駅北（5番のりば）',
      destination: '関西大学（高槻キャンパス）',
      rideMinutes: 20,
      fareLabel: '¥260目安',
      note: '1限〜3限前は直行・臨時便が重点運行されます。',
      officialUrl: 'https://www.keihanbus.jp/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(7, 55, 10, 5, 10),
        buildIntervalTimes(10, 25, 18, 25, 20),
        ['19:00', '19:40']
      ),
      saturdayTimes: buildIntervalTimes(8, 25, 16, 25, 30),
      returnTrip: {
        origin: '関西大学（高槻キャンパス）',
        destination: 'JR高槻駅北',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(7, 55, 10, 5, 10),
            buildIntervalTimes(10, 25, 18, 25, 20),
            ['19:00', '19:40']
          ),
          25
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 25, 16, 25, 30), 25),
      },
    },
    {
      id: 'kansai_sakai_shuttle',
      campusTags: ['堺', '千里山'],
      routeKind: 'shuttle',
      scheduleAccuracy: 'official',
      routeName: '堺キャンパス ⇔ 千里山キャンパス 直通シャトル',
      origin: '堺キャンパス（浅香山駅前）',
      destination: '千里山キャンパス',
      rideMinutes: 60,
      fareLabel: 'バス券 ¥200（復路 ¥100 / 要事前登録）',
      serviceSummary: '通常授業日のみ運行（土日祝・授業期間外は運休）',
      note: '千里山は関大前駅徒歩5分・JR吹田発阪急バスも利用可。堺は南海高野線浅香山駅すぐ。復路（千里山発）は梅田・難波・天王寺・堺東経由で約90分です。',
      officialUrl: 'https://www.hankyubus.co.jp/',
      weekdayTimes: ['12:20', '14:40', '16:20', '18:00'],
      saturdayTimes: [],
      returnTrip: {
        origin: '千里山キャンパス（天六・梅田・難波・天王寺経由）',
        destination: '堺キャンパス（堺東経由）',
        serviceSummary: '通常授業日 夜間便運行（所要約90分）',
        weekdayTimes: ['19:30', '21:00', '22:10'],
        saturdayTimes: [],
      },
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
      officialUrl: 'https://www.seibubus.co.jp/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(8, 10, 10, 30, 8),
        buildIntervalTimes(10, 45, 18, 15, 15),
        ['18:45', '19:15', '19:50']
      ),
      saturdayTimes: buildIntervalTimes(8, 30, 16, 30, 25),
      returnTrip: {
        origin: '早稲田大学（所沢キャンパス）',
        destination: '小手指駅南口',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(8, 10, 10, 30, 8),
            buildIntervalTimes(10, 45, 18, 15, 15),
            ['18:45', '19:15', '19:50']
          ),
          20
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 30, 16, 30, 25), 20),
      },
    },
    {
      id: 'waseda_shinjuku_shuttle',
      campusTags: ['早稲田', '西早稲田', '戸山'],
      routeKind: 'shuttle',
      scheduleAccuracy: 'official',
      routeName: '早稲田・戸山 ⇔ 西早稲田 学内連絡バス',
      origin: '早稲田キャンパス正門（戸山徒歩圏）',
      destination: '西早稲田キャンパス',
      rideMinutes: 10,
      fareLabel: '学生証提示で無料',
      note: '2限〜5限の授業間移動（休み時間帯）中心に運行。戸山は早稲田駅から徒歩5分です。',
      officialUrl: 'https://www.waseda.jp/top/',
      weekdayTimes: ['09:50', '10:25', '12:00', '12:25', '14:40', '16:35', '18:30'],
      saturdayTimes: ['10:25', '12:25', '14:40'],
      returnTrip: {
        origin: '西早稲田キャンパス',
        destination: '早稲田キャンパス正門（戸山徒歩圏）',
        serviceSummary: '西早稲田発の帰路便も授業時間帯に合わせて運行',
        weekdayTimes: ['10:10', '10:45', '12:15', '12:45', '15:00', '16:55', '18:50'],
        saturdayTimes: ['10:45', '12:45', '15:00'],
      },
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
      returnTrip: {
        origin: '慶應大学（本館前/中庭）',
        destination: '湘南台駅西口',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(8, 0, 10, 40, 7),
            buildIntervalTimes(11, 0, 18, 0, 12),
            buildIntervalTimes(18, 20, 21, 0, 20)
          ),
          20
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 30, 18, 0, 20), 20),
      },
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
      officialUrl: 'https://www.osaka-u.ac.jp/ja/access/bus',
      weekdayTimes: buildIntervalTimes(8, 20, 18, 20, 30),
      saturdayTimes: [],
      returnTrip: {
        origin: '吹田（コンベンション前）・箕面キャンパス',
        destination: '豊中キャンパス（図書館前）',
        weekdayTimes: buildIntervalTimes(8, 50, 18, 50, 30),
        saturdayTimes: [],
      },
    },
  ],
  kyoto: [
    {
      id: 'kyoto_intercampus_bus',
      campusTags: ['吉田', '桂', '宇治'],
      scheduleAccuracy: 'official',
      routeName: '京大連絡バス（吉田 ⇔ 桂・宇治）',
      origin: '吉田キャンパス（本部構内正門付近）',
      destination: '桂キャンパス（C・Aクラスター）/ 宇治',
      rideMinutes: 50,
      fareLabel: '学生・教職員無料（要学生証）',
      note: '吉田⇔桂（所要約55分・1日15便）および吉田⇔宇治（所要約50分・1日7便）を平日運行。土日祝・休業期運休。',
      officialUrl: 'https://www.kyoto-u.ac.jp/ja/access',
      weekdayTimes: [
        '08:45', '09:15', '09:55', '10:40', '11:05',
        '12:10', '12:25', '13:35', '14:25', '15:15',
        '15:35', '16:20', '17:00', '18:10', '18:45',
      ],
      saturdayTimes: [],
      returnTrip: {
        origin: '桂キャンパス / 宇治キャンパス',
        destination: '吉田キャンパス（本部構内）',
        serviceSummary: '桂発 14便 / 宇治発 7便（平日のみ運行・大学公式時刻表準拠）',
        weekdayTimes: [
          '09:15', '09:55', '10:40', '11:05', '12:10',
          '12:25', '13:35', '14:25', '15:10', '15:35',
          '16:25', '17:00', '18:10', '18:45',
        ],
        saturdayTimes: [],
      },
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
      officialUrl: 'https://www.chuo-u.ac.jp/access/tama/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(8, 10, 10, 30, 10),
        buildIntervalTimes(10, 50, 18, 30, 15)
      ),
      saturdayTimes: buildIntervalTimes(8, 45, 16, 45, 25),
      returnTrip: {
        origin: '中央大学',
        destination: 'JR豊田駅北口 / 多摩センター方面',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(8, 10, 10, 30, 10),
            buildIntervalTimes(10, 50, 18, 30, 15)
          ),
          20
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 45, 16, 45, 25), 20),
      },
    },
    {
      id: 'chuo_tokyo_campuses',
      campusTags: ['後楽園', '茗荷谷', '市ヶ谷田町'],
      routeKind: 'station_walk',
      routeName: '後楽園・茗荷谷・市ヶ谷田町（都心キャンパス 駅直結）',
      origin: '後楽園 / 茗荷谷 / 市ケ谷 各駅',
      destination: '後楽園・茗荷谷・市ヶ谷田町キャンパス',
      rideMinutes: 5,
      fareLabel: '地下鉄・JR各駅 徒歩1〜5分',
      serviceSummary: '丸ノ内線・南北線・三田線・有楽町線など鉄道アクセスが基本',
      note: '後楽園（後楽園駅徒歩5分・春日駅徒歩6分）、茗荷谷（茗荷谷駅徒歩1分）、市ヶ谷田町（市ケ谷駅徒歩5分）です。',
      officialUrl: 'https://www.chuo-u.ac.jp/access/',
      weekdayTimes: [],
      saturdayTimes: [],
    },
  ],
  hosei: [
    {
      id: 'hosei_tama_bus',
      campusTags: ['多摩'],
      routeKind: 'public_bus',
      routeName: 'めじろ台 / 相原 / 西八王子 ⇔ 法政大学多摩（京王バス）',
      origin: 'めじろ台駅・JR相原駅',
      destination: '法政大学（正門・スポーツ健康前）',
      rideMinutes: 14,
      fareLabel: '¥230目安',
      note: '朝1〜2限前は相原・めじろ台両方から急行直通便が運行されます。',
      officialUrl: 'https://www.hosei.ac.jp/tama/access/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(8, 15, 10, 35, 10),
        buildIntervalTimes(11, 0, 18, 0, 20)
      ),
      saturdayTimes: buildIntervalTimes(8, 40, 16, 40, 30),
      returnTrip: {
        origin: '法政大学（正門・スポーツ健康前）',
        destination: 'めじろ台駅・JR相原駅',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(8, 15, 10, 35, 10),
            buildIntervalTimes(11, 0, 18, 0, 20)
          ),
          20
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 40, 16, 40, 30), 20),
      },
    },
    {
      id: 'hosei_koganei_keio',
      campusTags: ['小金井'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '東小金井・武蔵小金井駅 ⇔ 法政大学（京王バス 東01/02・武03/04）',
      origin: 'JR東小金井駅 / 武蔵小金井駅北口',
      destination: '法政大学（小金井キャンパス）',
      rideMinutes: 8,
      fareLabel: '京王バス路線運賃（CoCoバス利用可）',
      serviceSummary: '大学公式で徒歩ではなく京王バス利用を推奨（東01・02は約5〜10分）',
      note: '東小金井駅（東01・02）および武蔵小金井駅北口（武03・04・CoCoバス北東部循環）が「法政大学」停留所に停車します。',
      officialUrl: 'https://www.bus-navi.com/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(7, 20, 9, 50, 10),
        buildIntervalTimes(10, 0, 17, 0, 15),
        buildIntervalTimes(17, 15, 22, 0, 15)
      ),
      saturdayTimes: buildIntervalTimes(7, 45, 21, 30, 15),
      holidayTimes: buildIntervalTimes(8, 0, 21, 0, 20),
      returnTrip: {
        origin: '法政大学（小金井キャンパス）',
        destination: 'JR東小金井駅 / 武蔵小金井駅北口',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(7, 20, 9, 50, 10),
            buildIntervalTimes(10, 0, 17, 0, 15),
            buildIntervalTimes(17, 15, 22, 0, 15)
          ),
          10
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 45, 21, 30, 15), 10),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 0, 21, 0, 20), 10),
      },
    },
    {
      id: 'hosei_ichigaya_access',
      campusTags: ['市ケ谷'],
      routeKind: 'station_walk',
      routeName: '市ケ谷・飯田橋駅 徒歩10分（市ケ谷キャンパス）',
      origin: 'JR・地下鉄 市ケ谷駅 / 飯田橋駅',
      destination: '法政大学 市ケ谷キャンパス',
      rideMinutes: 10,
      fareLabel: 'JR・メトロ各線 徒歩約10分',
      serviceSummary: '都心キャンパスのため鉄道徒歩アクセスが基本',
      note: 'JR総武線・有楽町線・南北線・新宿線「市ケ谷駅」および「飯田橋駅」から外濠沿いに徒歩約10分です。',
      officialUrl: 'https://www.hosei.ac.jp/ichigaya/access/',
      weekdayTimes: [],
      saturdayTimes: [],
    },
  ],
  meiji: [
    {
      id: 'meiji_ikuta_bus',
      campusTags: ['生田'],
      routeKind: 'public_bus',
      routeName: '向ヶ丘遊園 / 生田 ⇔ 明治大学正門（小田急バス）',
      origin: '向ヶ丘遊園駅北口',
      destination: '明治大学正門',
      rideMinutes: 10,
      fareLabel: '¥220（IC ¥216目安）',
      note: '生田駅からの徒歩ルート（約10分・急坂あり）と併用できます。',
      officialUrl: 'https://www.odakyubus.co.jp/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(8, 5, 10, 25, 10),
        buildIntervalTimes(10, 45, 18, 45, 15)
      ),
      saturdayTimes: buildIntervalTimes(8, 35, 17, 5, 25),
      returnTrip: {
        origin: '明治大学正門',
        destination: '向ヶ丘遊園駅北口',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(8, 5, 10, 25, 10),
            buildIntervalTimes(10, 45, 18, 45, 15)
          ),
          15
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 35, 17, 5, 25), 15),
      },
    },
    {
      id: 'meiji_toshin_access',
      campusTags: ['駿河台', '和泉', '中野'],
      routeKind: 'station_walk',
      routeName: '駿河台（御茶ノ水）・和泉（明大前）・中野 駅徒歩アクセス',
      origin: '御茶ノ水 / 明大前 / 中野 各駅',
      destination: '明治大学 各都心キャンパス',
      rideMinutes: 5,
      fareLabel: '最寄り鉄道駅 徒歩3〜8分',
      serviceSummary: '駿河台（徒歩3分）・和泉（徒歩5分）・中野（徒歩8分）',
      note: '御茶ノ水駅（都営バス東43・茶51）、明大前駅、中野駅とも鉄道アクセスが中心です。',
      officialUrl: 'https://www.meiji.ac.jp/koho/campus_guide/suruga/access.html',
      weekdayTimes: [],
      saturdayTimes: [],
    },
  ],
  tsukuba: [
    {
      id: 'tsukuba_loop_bus',
      campusTags: ['筑波'],
      routeKind: 'public_bus',
      routeName: 'つくばセンター ⇔ 筑波大学循環（右回り・左回り）',
      origin: 'つくば駅（6番のりば）',
      destination: '筑波大学（第一・第二エリア・病院等）',
      rideMinutes: 12,
      fareLabel: '関東鉄道バス ¥180〜¥270',
      note: '深夜便以外は右回り・左回りが交互に運行されます。学生定期（キャンパスバス券）対応。',
      officialUrl: 'https://www.tsukuba.ac.jp/access/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(7, 50, 10, 10, 10),
        buildIntervalTimes(10, 25, 18, 25, 15),
        ['18:55', '19:30', '20:10']
      ),
      saturdayTimes: buildIntervalTimes(8, 30, 18, 0, 25),
      holidayTimes: buildIntervalTimes(9, 0, 17, 0, 35),
      returnTrip: {
        origin: '筑波大学（第一・第二エリア・筑波大学中央）',
        destination: 'つくばセンター（つくば駅）',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(7, 50, 10, 10, 10),
            buildIntervalTimes(10, 25, 18, 25, 15),
            ['18:55', '19:30', '20:10']
          ),
          15
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 30, 18, 0, 25), 15),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(9, 0, 17, 0, 35), 15),
      },
    },
    {
      id: 'tsukuba_tokyo_myogadani',
      campusTags: ['東京（茗荷谷）'],
      routeKind: 'station_walk',
      routeName: '茗荷谷駅 徒歩2分（東京キャンパス文京校舎）',
      origin: '東京メトロ丸ノ内線 茗荷谷駅',
      destination: '筑波大学 東京キャンパス',
      rideMinutes: 2,
      fareLabel: '茗荷谷駅徒歩2分（都営バス 都02も停車）',
      serviceSummary: '東京メトロ丸ノ内線 茗荷谷駅1番出口すぐ',
      note: '大塚三丁目・茗荷谷駅前を通る都営バス都02系統・都02乙系統も利用できます。',
      officialUrl: 'https://www.tsukuba.ac.jp/access/',
      weekdayTimes: [],
      saturdayTimes: [],
    },
  ],
  kyushu: [
    {
      id: 'kyushu_ito_bus',
      campusTags: ['伊都'],
      routeKind: 'public_bus',
      routeName: '九大学研都市駅 ⇔ 九大伊都キャンパス（昭和バス）',
      origin: 'JR九大学研都市駅',
      destination: '九大ビッグオレンジ・センターゾーン',
      rideMinutes: 15,
      fareLabel: '¥360目安（伊都パス対応）',
      note: '朝1・2限前は急行便（直行）が連続発車します。',
      officialUrl: 'https://www.kyushu-u.ac.jp/ja/campus/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(7, 55, 10, 15, 7),
        buildIntervalTimes(10, 30, 18, 30, 15),
        ['19:00', '19:40', '20:20']
      ),
      saturdayTimes: buildIntervalTimes(8, 30, 18, 0, 25),
      holidayTimes: buildIntervalTimes(9, 0, 17, 0, 35),
      returnTrip: {
        origin: '九大ビッグオレンジ・センターゾーン',
        destination: 'JR九大学研都市駅',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(7, 55, 10, 15, 7),
            buildIntervalTimes(10, 30, 18, 30, 15),
            ['19:00', '19:40', '20:20']
          ),
          20
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 30, 18, 0, 25), 20),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(9, 0, 17, 0, 35), 20),
      },
    },
    {
      id: 'kyushu_fukuoka_city_campuses',
      campusTags: ['病院', '大橋', '筑紫'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '病院（馬出）・大橋・筑紫 各キャンパス交通案内（西鉄バス・鉄道）',
      origin: '博多駅 / 天神 / 馬出九大病院前・西鉄大橋・大野城',
      destination: '病院（馬出）/ 大橋 / 筑紫キャンパス',
      rideMinutes: 10,
      fareLabel: '地下鉄・JR・西鉄バス路線運賃',
      serviceSummary: '病院（馬出九大病院前すぐ）・大橋（西鉄大橋徒歩5分）・筑紫（大野城徒歩10分）',
      note: '各地区へは地下鉄・西鉄電車のほか、博多駅・天神方面からの西鉄バス路線網も利用できます。',
      officialUrl: 'https://www.nishitetsu.jp/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(7, 0, 9, 45, 12),
        buildIntervalTimes(10, 0, 17, 0, 15),
        buildIntervalTimes(17, 15, 22, 0, 15)
      ),
      saturdayTimes: buildIntervalTimes(7, 30, 21, 30, 20),
      holidayTimes: buildIntervalTimes(8, 0, 21, 0, 20),
      returnTrip: {
        origin: '病院（馬出）/ 大橋 / 筑紫キャンパス',
        destination: '博多駅 / 天神 / 最寄駅',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(7, 0, 9, 45, 12),
            buildIntervalTimes(10, 0, 17, 0, 15),
            buildIntervalTimes(17, 15, 22, 0, 15)
          ),
          12
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 30, 21, 30, 20), 12),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 0, 21, 0, 20), 12),
      },
    },
  ],
  hiroshima: [
    {
      id: 'hiroshima_saijo_bus',
      campusTags: ['東広島'],
      routeKind: 'public_bus',
      routeName: 'JR西条駅 ⇔ 広大中央口循環（芸陽・JRバス）',
      origin: 'JR西条駅',
      destination: '広大中央口・大学会館前',
      rideMinutes: 18,
      fareLabel: '¥300目安',
      note: '広大中央口行き（北口/西口循環）の両系統があります。',
      officialUrl: 'https://www.hiroshima-u.ac.jp/access',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(7, 55, 10, 15, 10),
        buildIntervalTimes(10, 35, 18, 35, 20)
      ),
      saturdayTimes: buildIntervalTimes(8, 35, 17, 35, 30),
      returnTrip: {
        origin: '広大中央口・大学会館前',
        destination: 'JR西条駅',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(7, 55, 10, 15, 10),
            buildIntervalTimes(10, 35, 18, 35, 20)
          ),
          20
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 35, 17, 35, 30), 20),
      },
    },
    {
      id: 'hiroshima_kasumi_higashisenda',
      campusTags: ['霞', '東千田'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '広島駅・紙屋町 ⇔ 大学病院前・日赤病院前（広電・広島バス）',
      origin: '広島駅南口（4番まちのわループ）/ 紙屋町（広島バス23号線）',
      destination: '大学病院前（霞）/ 日赤病院前（東千田）',
      rideMinutes: 15,
      fareLabel: '¥240（広島市内均一・IC対応）',
      serviceSummary: '平日・土休日運行（東千田へは広島バス50号線・広電1番線も利用可）',
      note: '霞は広島駅南口4番のりば「まちのわループ（右回り）」約15分・紙屋町発広島バス23号線約20分。東千田は「日赤病院前」下車です。',
      officialUrl: 'https://www.hiroshima-u.ac.jp/access',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(7, 15, 9, 45, 10),
        buildIntervalTimes(10, 0, 17, 0, 15),
        buildIntervalTimes(17, 15, 21, 30, 15)
      ),
      saturdayTimes: buildIntervalTimes(7, 45, 21, 0, 20),
      holidayTimes: buildIntervalTimes(8, 15, 20, 30, 20),
      returnTrip: {
        origin: '大学病院前（霞）/ 日赤病院前（東千田）',
        destination: '広島駅南口 / 紙屋町',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(7, 15, 9, 45, 10),
            buildIntervalTimes(10, 0, 17, 0, 15),
            buildIntervalTimes(17, 15, 21, 30, 15)
          ),
          15
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 45, 21, 0, 20), 15),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 15, 20, 30, 20), 15),
      },
    },
  ],
  kanazawa: [
    {
      id: 'kanazawa_kakuma_bus',
      campusTags: ['角間'],
      routeKind: 'public_bus',
      routeName: '金沢駅東口 ⇔ 金沢大学（角間）（北鉄バス91/93/94/97）',
      origin: '金沢駅兼六園口（6番）',
      destination: '金沢大学（中央・自然研前）',
      rideMinutes: 35,
      fareLabel: '¥390目安',
      note: '93・94・97系統が角間キャンパスに乗り入れます。冬季雪天時は余裕を持ってご乗車ください。',
      officialUrl: 'https://www.kanazawa-u.ac.jp/university/access/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(7, 45, 9, 45, 12),
        buildIntervalTimes(10, 10, 18, 10, 20)
      ),
      saturdayTimes: buildIntervalTimes(8, 30, 17, 30, 30),
      returnTrip: {
        origin: '金沢大学（中央・自然研前）',
        destination: '金沢駅兼六園口',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(7, 45, 9, 45, 12),
            buildIntervalTimes(10, 10, 18, 10, 20)
          ),
          40
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 30, 17, 30, 30), 40),
      },
    },
    {
      id: 'kanazawa_takaramachi_bus',
      campusTags: ['宝町・鶴間'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '金沢駅 ⇔ 小立野（宝町・鶴間キャンパス）（北鉄バス 10〜16系統）',
      origin: '金沢駅兼六園口（6・8番）/ 金沢港口（5番）',
      destination: '小立野（宝町・鶴間キャンパスすぐ）',
      rideMinutes: 20,
      fareLabel: '北鉄バス路線運賃（タッチ決済等対応）',
      serviceSummary: '6番（11/12/16系統）・8番（13/14系統）・西口5番（10系統）が発着',
      note: '全国交通系ICカード非対応路線があるため、現金・北鉄デジタル乗車券・タッチ決済等の準備をおすすめします。',
      officialUrl: 'https://www.kanazawa-u.ac.jp/university/access/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(7, 15, 9, 45, 10),
        buildIntervalTimes(10, 0, 17, 0, 15),
        buildIntervalTimes(17, 15, 21, 30, 15)
      ),
      saturdayTimes: buildIntervalTimes(7, 45, 21, 0, 20),
      holidayTimes: buildIntervalTimes(8, 15, 20, 30, 20),
      returnTrip: {
        origin: '小立野（宝町・鶴間キャンパス）',
        destination: '金沢駅兼六園口 / 金沢港口',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(7, 15, 9, 45, 10),
            buildIntervalTimes(10, 0, 17, 0, 15),
            buildIntervalTimes(17, 15, 21, 30, 15)
          ),
          20
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 45, 21, 0, 20), 20),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 15, 20, 30, 20), 20),
      },
    },
  ],
  tohoku: [
    {
      id: 'tohoku_campus_shuttle',
      campusTags: ['川内', '青葉山', '片平'],
      routeKind: 'shuttle',
      scheduleAccuracy: 'official',
      routeName: '青葉山 ⇔ 川内 ⇔ 片平 学内連絡シャトル（青葉山連絡バス）',
      origin: '青葉山新キャンパス / 川内北',
      destination: '川内・片平キャンパス',
      rideMinutes: 15,
      fareLabel: '学生・教職員無料',
      note: '地下鉄東西線（青葉山駅・川内駅）と併用して教室間を移動できます。',
      officialUrl: 'https://www.tohoku.ac.jp/japanese/',
      weekdayTimes: ['08:15', '09:20', '10:35', '12:15', '13:35', '15:10', '16:45', '18:05'],
      saturdayTimes: [],
      returnTrip: {
        origin: '片平・川内キャンパス',
        destination: '青葉山キャンパス',
        serviceSummary: '片平・川内発の復路便も平日授業日ダイヤで運行',
        weekdayTimes: ['08:40', '09:45', '11:00', '12:40', '14:00', '15:35', '17:10', '18:30'],
        saturdayTimes: [],
      },
    },
    {
      id: 'tohoku_seiryo_sendai_bus',
      campusTags: ['星陵'],
      routeKind: 'public_bus',
      scheduleAccuracy: 'estimated',
      routeName: '仙台駅西口 ⇔ 東北大学病院前（仙台市営バス）',
      origin: '仙台駅西口バスプール（9・10・15番）',
      destination: '東北大学病院前 / 交通局東北大学病院前（星陵）',
      rideMinutes: 17,
      fareLabel: '仙台市営バス路線運賃（icsca・Suica対応）',
      serviceSummary: '平日・土休日運行（北四番丁駅から徒歩約9〜15分）',
      note: '仙台駅西口9・10・15番等から北山・子平町循環や東北大学病院経由便が発着します。',
      officialUrl: 'https://www.city.sendai.jp/',
      weekdayTimes: mergeSortedTimes(
        buildIntervalTimes(7, 0, 9, 45, 10),
        buildIntervalTimes(10, 0, 17, 0, 15),
        buildIntervalTimes(17, 15, 22, 0, 15)
      ),
      saturdayTimes: buildIntervalTimes(7, 30, 21, 30, 20),
      holidayTimes: buildIntervalTimes(8, 0, 21, 0, 20),
      returnTrip: {
        origin: '東北大学病院前 / 交通局東北大学病院前（星陵）',
        destination: '仙台駅西口バスプール',
        weekdayTimes: shiftTimesByMinutes(
          mergeSortedTimes(
            buildIntervalTimes(7, 0, 9, 45, 10),
            buildIntervalTimes(10, 0, 17, 0, 15),
            buildIntervalTimes(17, 15, 22, 0, 15)
          ),
          18
        ),
        saturdayTimes: shiftTimesByMinutes(buildIntervalTimes(7, 30, 21, 30, 20), 18),
        holidayTimes: shiftTimesByMinutes(buildIntervalTimes(8, 0, 21, 0, 20), 18),
      },
    },
  ],
};

function parseMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map((n) => Number.parseInt(n, 10));
  if (!Number.isInteger(h) || !Number.isInteger(m)) return -1;
  return h * 60 + m;
}

export function formatArrivalClock(departureHhmm: string, rideMinutes: number): string {
  const depMins = parseMinutes(departureHhmm);
  if (depMins < 0 || !Number.isFinite(rideMinutes) || rideMinutes <= 0) return departureHhmm;
  const arr = (depMins + Math.round(rideMinutes)) % 1440;
  const hh = String(Math.floor(arr / 60)).padStart(2, '0');
  const mm = String(arr % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function resolveRouteViewForDirection(
  route: ShuttleRouteSchedule,
  direction: ShuttleDirection
) {
  if (direction === 'outbound') {
    return {
      origin: route.origin,
      destination: route.destination,
      serviceSummary: route.serviceSummary,
      note: route.note,
      officialUrl: route.officialUrl,
      weekdayTimes: route.weekdayTimes,
      saturdayTimes: route.saturdayTimes,
      holidayTimes: route.holidayTimes ?? [],
    };
  }
  const ret = route.returnTrip;
  const retWeek = ret?.weekdayTimes ?? [];
  const retSat = ret?.saturdayTimes ?? [];
  const retHol = ret?.holidayTimes ?? [];
  const hasExplicitReturnTimes = retWeek.length > 0 || retSat.length > 0 || retHol.length > 0;
  return {
    origin: ret?.origin ?? route.destination,
    destination: ret?.destination ?? route.origin,
    serviceSummary:
      ret?.serviceSummary ??
      (hasExplicitReturnTimes
        ? route.serviceSummary
        : '大学発（復路）の時刻表はバス停または公式運行情報からご確認ください'),
    note: ret?.note ?? route.note,
    officialUrl: ret?.officialUrl ?? route.officialUrl,
    weekdayTimes: retWeek,
    saturdayTimes: retSat,
    holidayTimes: retHol,
  };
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

export interface ShuttleRemoteCatalogRoutePatch {
  scheduleAccuracy?: ShuttleScheduleAccuracy;
  rideMinutes?: number;
  serviceSummary?: string;
  note?: string;
  officialUrl?: string;
  weekdayTimes?: string[];
  saturdayTimes?: string[];
  holidayTimes?: string[];
  returnTrip?: ShuttleReturnTripSpec;
}

export interface ShuttleRemoteCatalogV1 {
  schemaVersion: 1;
  updatedAt: string;
  routes: Record<string, ShuttleRemoteCatalogRoutePatch>;
}

let remoteRouteOverrides: Record<string, ShuttleRemoteCatalogRoutePatch> = {};
let remoteOverrideRevision = 0;

function sanitizeTimeList(list: unknown): string[] | undefined {
  if (!Array.isArray(list)) return undefined;
  const cleaned = list
    .filter((v): v is string => typeof v === 'string' && /^\d{2}:\d{2}$/.test(v.trim()))
    .map((v) => v.trim());
  return cleaned;
}

/** Applies monthly/remote bus schedule overrides in memory without modifying bundled baselines. */
export function applyRemoteShuttleOverrides(catalog: unknown): number {
  if (!catalog || typeof catalog !== 'object') return 0;
  const obj = catalog as Record<string, unknown>;
  if (obj.schemaVersion !== 1 || !obj.routes || typeof obj.routes !== 'object') return 0;
  const next: Record<string, ShuttleRemoteCatalogRoutePatch> = {};
  for (const [routeId, rawPatch] of Object.entries(obj.routes as Record<string, unknown>)) {
    if (!routeId || !rawPatch || typeof rawPatch !== 'object') continue;
    const p = rawPatch as Record<string, unknown>;
    const patch: ShuttleRemoteCatalogRoutePatch = {};
    if (p.scheduleAccuracy === 'official' || p.scheduleAccuracy === 'estimated') {
      patch.scheduleAccuracy = p.scheduleAccuracy;
    }
    if (typeof p.rideMinutes === 'number' && Number.isFinite(p.rideMinutes) && p.rideMinutes > 0) {
      patch.rideMinutes = Math.round(p.rideMinutes);
    }
    if (typeof p.serviceSummary === 'string' && p.serviceSummary.trim()) {
      patch.serviceSummary = p.serviceSummary.trim();
    }
    if (typeof p.note === 'string' && p.note.trim()) {
      patch.note = p.note.trim();
    }
    if (typeof p.officialUrl === 'string' && /^https?:\/\//i.test(p.officialUrl.trim())) {
      patch.officialUrl = p.officialUrl.trim();
    }
    const wd = sanitizeTimeList(p.weekdayTimes);
    const sat = sanitizeTimeList(p.saturdayTimes);
    const hol = sanitizeTimeList(p.holidayTimes);
    if (wd) patch.weekdayTimes = wd;
    if (sat) patch.saturdayTimes = sat;
    if (hol) patch.holidayTimes = hol;
    if (p.returnTrip && typeof p.returnTrip === 'object') {
      const rt = p.returnTrip as Record<string, unknown>;
      const retPatch: ShuttleReturnTripSpec = {};
      if (typeof rt.origin === 'string' && rt.origin.trim()) retPatch.origin = rt.origin.trim();
      if (typeof rt.destination === 'string' && rt.destination.trim()) {
        retPatch.destination = rt.destination.trim();
      }
      if (typeof rt.serviceSummary === 'string' && rt.serviceSummary.trim()) {
        retPatch.serviceSummary = rt.serviceSummary.trim();
      }
      if (typeof rt.note === 'string' && rt.note.trim()) retPatch.note = rt.note.trim();
      if (typeof rt.officialUrl === 'string' && /^https?:\/\//i.test(rt.officialUrl.trim())) {
        retPatch.officialUrl = rt.officialUrl.trim();
      }
      const rwd = sanitizeTimeList(rt.weekdayTimes);
      const rsat = sanitizeTimeList(rt.saturdayTimes);
      const rhol = sanitizeTimeList(rt.holidayTimes);
      if (rwd) retPatch.weekdayTimes = rwd;
      if (rsat) retPatch.saturdayTimes = rsat;
      if (rhol) retPatch.holidayTimes = rhol;
      patch.returnTrip = retPatch;
    }
    if (Object.keys(patch).length > 0) {
      next[routeId] = patch;
    }
  }
  remoteRouteOverrides = next;
  remoteOverrideRevision += 1;
  return Object.keys(next).length;
}

export function clearRemoteShuttleOverrides(): void {
  remoteRouteOverrides = {};
  remoteOverrideRevision += 1;
}

export function getShuttleScheduleRevision(): number {
  return remoteOverrideRevision;
}

function mergeRouteWithOverride(route: ShuttleRouteSchedule): ShuttleRouteSchedule {
  const patch = remoteRouteOverrides[route.id];
  if (!patch) return route;
  return {
    ...route,
    scheduleAccuracy: patch.scheduleAccuracy ?? route.scheduleAccuracy,
    rideMinutes: patch.rideMinutes ?? route.rideMinutes,
    serviceSummary: patch.serviceSummary ?? route.serviceSummary,
    note: patch.note ?? route.note,
    officialUrl: patch.officialUrl ?? route.officialUrl,
    weekdayTimes: patch.weekdayTimes ?? route.weekdayTimes,
    saturdayTimes: patch.saturdayTimes ?? route.saturdayTimes,
    holidayTimes: patch.holidayTimes ?? route.holidayTimes,
    returnTrip: patch.returnTrip
      ? {
          ...(route.returnTrip ?? {}),
          ...patch.returnTrip,
        }
      : route.returnTrip,
  };
}

export function getShuttleRoutesForUniversity(uniOrId: string, campusName?: string): ShuttleRouteSchedule[] {
  const meta = getUniversityMeta(uniOrId);
  const uniId = meta.id;
  const baseRaw = UNI_SHUTTLE_ROUTES[uniId] ?? EXTRA_40_UNIVERSITY_BUS_ROUTES[uniId] ?? [];
  const raw = baseRaw.map(mergeRouteWithOverride);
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
        routeKind: 'public_bus',
        routeName: `${station} ⇔ ${campusLabel}（アクセス案内）`,
        origin: station,
        destination: `${meta.shortName} ${campusLabel}`,
        rideMinutes: 12,
        fareLabel: '路線運賃・ICカード対応',
        serviceSummary: '最寄り駅・周辺路線バス・大学公式アクセスページで確認できます',
        note: '時刻表・運行状況は各バス会社または大学公式アクセスページをご確認ください。',
        weekdayTimes: [],
        saturdayTimes: [],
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
  direction?: ShuttleDirection;
  nowMs?: number;
  limit?: number;
}): ShuttleRouteLiveState[] {
  const nowMs = params.nowMs ?? Date.now();
  const limit = params.limit ?? 3;
  const direction: ShuttleDirection = params.direction ?? 'outbound';
  const ctx = getJstShuttleDayContext(nowMs);
  const routes = getShuttleRoutesForUniversity(params.uniOrId, params.campusName);

  return routes.map((route) => {
    const view = resolveRouteViewForDirection(route, direction);
    const pool =
      ctx.dayType === 'weekday'
        ? view.weekdayTimes
        : ctx.dayType === 'saturday'
          ? view.saturdayTimes
          : view.holidayTimes;
    const upcoming = pool
      .map((timeStr) => ({ timeStr, mins: parseMinutes(timeStr) }))
      .filter((item) => item.mins >= ctx.minutesNow)
      .sort((a, b) => a.mins - b.mins);

    return {
      route,
      direction,
      effectiveOrigin: view.origin,
      effectiveDestination: view.destination,
      effectiveServiceSummary: view.serviceSummary,
      effectiveNote: view.note,
      effectiveOfficialUrl: view.officialUrl,
      effectiveWeekdayTimes: view.weekdayTimes,
      effectiveSaturdayTimes: view.saturdayTimes,
      effectiveHolidayTimes: view.holidayTimes,
      dayType: ctx.dayType,
      scheduleLabel: ctx.scheduleLabel,
      nextDepartures: upcoming.slice(0, limit).map((u) => ({
        timeStr: u.timeStr,
        arrivalTimeStr: formatArrivalClock(u.timeStr, route.rideMinutes),
        waitMinutes: Math.max(0, u.mins - ctx.minutesNow),
      })),
      isServiceEnded: pool.length === 0 || upcoming.length === 0,
      remainingCount: upcoming.length,
    };
  });
}
