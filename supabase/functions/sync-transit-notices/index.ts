// Supabase Edge Function: sync-transit-notices (v12.0 Hardened Admin Function)
// Fetches live Japanese rail disruption info by region from Yahoo! Transit (`transit.yahoo.co.jp/diainfo/area/{2..9}`),
// matches lines near each supported university campus, and updates `public.university_notices` (`category = 'transit'`).
// Auth: Requires timing-safe match of SUPABASE_SERVICE_ROLE_KEY (Bearer) or X-Internal-Secret (INTERNAL_CRON_SECRET)
// Deploy: npx supabase functions deploy sync-transit-notices --no-verify-jwt

import { logStructured } from '../_shared/structuredLog.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.46.1';
import { insertFreshInAppNotificationsAndDispatchPush } from '../_shared/pushDispatch.ts';
import {
  formatTransitPushCopy,
  isRealTransitDisruption,
} from '../_shared/pushCopyFormat.ts';
import { expandTransitKeywordsWithStations } from '../_shared/transitStationLines.ts';
import {
  BASE_CORS_HEADERS,
  getJstDateString,
  isSafeTransitUrl,
  jsonResponse,
  verifyInternalAdminAuth,
} from '../_shared/security.ts';

interface AreaRow {
  lineName: string;
  status: string;
  detail: string;
  detailUrl: string;
}

interface UniTransitProfile {
  id: string;
  areaCode: number;
  stationLabel: string;
  lineKeywords: string[];
}

const AREA_URL = (areaCode: number) => `https://transit.yahoo.co.jp/diainfo/area/${areaCode}`;

// Area codes on transit.yahoo.co.jp:
// 2=北海道, 3=東北, 4=関東, 5=中部, 6=近畿, 7=中国, 8=四国, 9=九州
const UNIVERSITY_TRANSIT_PROFILES: UniTransitProfile[] = [
  // 関西 (area 6)
  { id: 'ritsumei', areaCode: 6, stationLabel: '北野白梅町・西院・円町・二条・北大路・南草津・草津・JR茨木・南茨木', lineKeywords: ['嵯峨野線', '山陰本線', '嵐電', '京福', 'JR京都線', '琵琶湖線', '草津線', '阪急京都', '大阪モノレール', '烏丸線', '京都市営東西'] },
  { id: 'doshisha', areaCode: 6, stationLabel: '今出川・出町柳・興戸・同志社前・新田辺・京田辺', lineKeywords: ['烏丸線', '近鉄京都', '学研都市', 'JR京都線', '京阪', '京阪鴨東'] },
  { id: 'kwangaku', areaCode: 6, stationLabel: '甲東園・仁川・門戸厄神・西宮北口・新三田・三田・大阪梅田', lineKeywords: ['阪急今津', '阪急神戸', '阪急京都', 'JR宝塚', 'JR神戸線', '神戸電鉄', '大阪メトロ'] },
  { id: 'kansai', areaCode: 6, stationLabel: '関大前・千里山・南千里・JR高槻・高槻市・浅香山・堺東', lineKeywords: ['阪急千里', '阪急京都', '堺筋線', 'JR京都線', '大阪メトロ', '南海高野', '阪和線'] },
  { id: 'kyoto', areaCode: 6, stationLabel: '出町柳・神宮丸太町・元田中・東山・黄檗・桂', lineKeywords: ['京阪', '京阪鴨東', '京阪宇治', '叡山', '烏丸線', '京都市営東西', '奈良線', '阪急京都', '阪急嵐山'] },
  { id: 'osaka', areaCode: 6, stationLabel: '阪大病院前・北千里・千里中央・石橋阪大前・柴原阪大前・箕面船場阪大前', lineKeywords: ['大阪モノレール', '彩都線', '阪急宝塚', '阪急千里', '阪急箕面', '北大阪急行'] },
  { id: 'kobe', areaCode: 6, stationLabel: '六甲・六甲道・大倉山・高速神戸・総合運動公園・深江', lineKeywords: ['阪急神戸', 'JR神戸', '阪神', '神戸市営地下鉄', '神戸高速'] },
  { id: 'kindai', areaCode: 6, stationLabel: '長瀬・八戸ノ里・俊徳道・JR長瀬・富雄・泉ケ丘・金剛', lineKeywords: ['近鉄大阪', '近鉄奈良', 'おおさか東', '泉北高速', '南海高野'] },
  { id: 'ryukoku', areaCode: 6, stationLabel: '龍谷大前深草・稲荷・くいな橋・瀬田・京都・梅小路京都西', lineKeywords: ['京阪', 'JR奈良', '奈良線', '琵琶湖線', '烏丸線', '嵯峨野線', '近鉄京都'] },
  { id: 'kyotosangyo', areaCode: 6, stationLabel: '上賀茂神社前・北大路・国際会館・二軒茶屋・出町柳', lineKeywords: ['烏丸線', '叡山', '京阪'] },
  { id: 'konan', areaCode: 6, stationLabel: '摂津本山・岡本・西宮北口・計算科学センター', lineKeywords: ['JR神戸', '阪急神戸', '阪急今津', '阪神', 'ポートライナー'] },

  // 関東 (area 4)
  { id: 'utokyo', areaCode: 4, stationLabel: '本郷三丁目・東大前・根津・湯島・春日・駒場東大前・渋谷・柏の葉キャンパス', lineKeywords: ['丸ノ内線', '南北線', '井の頭線', '大江戸線', '千代田線', '都営三田', '山手線', '中央線', '小田急', '田園都市', 'つくばエクスプレス', '常磐線'] },
  { id: 'isct', areaCode: 4, stationLabel: '大岡山・御茶ノ水・新御茶ノ水・すずかけ台・長津田・田町', lineKeywords: ['東急目黒', '東急大井町', '東急池上', '田園都市', '横浜線', '中央線', '中央総武線', '丸ノ内線', '千代田線', '山手線', '京浜東北'] },
  { id: 'hitotsubashi', areaCode: 4, stationLabel: '国立・谷保・一橋学園・神保町・竹橋', lineKeywords: ['中央線', '中央総武線', '南武線', '西武多摩湖', '武蔵野線', '半蔵門線', '都営三田', '都営新宿', '東西線'] },
  { id: 'waseda', areaCode: 4, stationLabel: '早稲田・高田馬場・西早稲田・面影橋・小手指', lineKeywords: ['東西線', '山手線', '都電荒川', '東京さくらトラム', '副都心線', '西武新宿', '西武池袋'] },
  { id: 'sophia', areaCode: 4, stationLabel: '四ツ谷・麹町・赤坂見附・市ケ谷・下落合', lineKeywords: ['中央線', '中央総武線', '総武線', '丸ノ内線', '南北線', '有楽町線', '西武新宿', '山手線'] },
  { id: 'tus', areaCode: 4, stationLabel: '飯田橋・神楽坂・九段下・金町・京成金町・運河', lineKeywords: ['中央総武線', '総武線', '東西線', '有楽町線', '南北線', '大江戸線', '常磐線', '京成', '東武アーバン'] },
  { id: 'icu', areaCode: 4, stationLabel: '武蔵境・三鷹・新小金井・多磨・調布', lineKeywords: ['中央線', '中央総武線', '西武多摩川', '京王線'] },
  { id: 'meiji', areaCode: 4, stationLabel: '御茶ノ水・新御茶ノ水・神保町・明大前・生田・向ヶ丘遊園・中野', lineKeywords: ['中央線', '中央総武線', '総武線', '丸ノ内線', '千代田線', '半蔵門線', '都営三田', '都営新宿', '京王線', '井の頭線', '小田急', '東西線'] },
  { id: 'aogaku', areaCode: 4, stationLabel: '表参道・渋谷・明治神宮前・淵野辺・橋本', lineKeywords: ['銀座線', '半蔵門線', '千代田線', '山手線', '東急東横', '横浜線'] },
  { id: 'rikkyo', areaCode: 4, stationLabel: '池袋・要町・雑司が谷・志木・新座', lineKeywords: ['山手線', '埼京', '湘南新宿', '東武東上', '西武池袋', '丸ノ内線', '有楽町線', '副都心線', '武蔵野線'] },
  { id: 'chuo', areaCode: 4, stationLabel: '中央大学・明星大学・多摩動物公園・高幡不動・後楽園・春日・茗荷谷・市ケ谷', lineKeywords: ['多摩都市モノレール', '京王', '中央線', '中央総武線', '丸ノ内線', '南北線', '都営三田', '大江戸線', '有楽町線'] },
  { id: 'hosei', areaCode: 4, stationLabel: '市ケ谷・飯田橋・めじろ台・西八王子・相原・東小金井', lineKeywords: ['中央線', '中央総武線', '総武線', '有楽町線', '南北線', '東西線', '都営新宿', '京王高尾', '京王線', '横浜線'] },
  { id: 'gakushuin', areaCode: 4, stationLabel: '目白・雑司が谷・高田馬場・学習院下・池袋', lineKeywords: ['山手線', '副都心線', '東京さくらトラム'] },
  { id: 'nihon', areaCode: 4, stationLabel: '水道橋・御茶ノ水・神保町・桜上水・三軒茶屋・津田沼・船橋日大前・江古田', lineKeywords: ['中央総武線', '総武線', '中央線', '京王線', '都営三田', '半蔵門線', '田園都市', '世田谷線', '東葉高速', '京成', '西武池袋', '小田急江ノ島'] },
  { id: 'toyo', areaCode: 4, stationLabel: '白山・本駒込・千石・巣鴨・赤羽・朝霞台・鶴ヶ島', lineKeywords: ['都営三田', '南北線', '山手線', '京浜東北', '埼京', '宇都宮線', '東武東上', '武蔵野線'] },
  { id: 'komazawa', areaCode: 4, stationLabel: '駒沢大学・三軒茶屋・桜新町・渋谷・自由が丘', lineKeywords: ['田園都市', '東急東横'] },
  { id: 'senshu', areaCode: 4, stationLabel: '神保町・九段下・水道橋・向ヶ丘遊園・生田・あざみ野', lineKeywords: ['都営新宿', '都営三田', '半蔵門線', '東西線', '中央総武線', '小田急', '田園都市'] },
  { id: 'teikyo', areaCode: 4, stationLabel: '高幡不動・聖蹟桜ヶ丘・大塚・帝京大学・十条・板橋本町・霞ケ関', lineKeywords: ['京王線', '多摩都市モノレール', '小田急多摩', '埼京', '都営三田', '丸ノ内線', '日比谷線', '千代田線'] },
  { id: 'meijigakuin', areaCode: 4, stationLabel: '白金台・白金高輪・高輪台・品川・目黒・戸塚', lineKeywords: ['南北線', '都営三田', '都営浅草', '山手線', '東海道', '湘南新宿', '横須賀線', 'ブルーライン'] },
  { id: 'seikei', areaCode: 4, stationLabel: '吉祥寺・三鷹・西荻窪・上石神井', lineKeywords: ['中央線', '中央総武線', '井の頭線', '西武新宿'] },
  { id: 'kokugakuin', areaCode: 4, stationLabel: '渋谷・表参道・恵比寿・たまプラーザ・あざみ野', lineKeywords: ['山手線', '銀座線', '半蔵門線', '千代田線', '東急東横', '井の頭線', '田園都市', 'ブルーライン'] },
  { id: 'shibaura', areaCode: 4, stationLabel: '豊洲・越中島・東大宮・大和田', lineKeywords: ['有楽町線', 'ゆりかもめ', '京葉線', '宇都宮線', '東武アーバン'] },
  { id: 'chibatech', areaCode: 4, stationLabel: '津田沼・新津田沼・京成津田沼・新習志野・押上', lineKeywords: ['総武線', '中央総武線', '京葉線', '武蔵野線', '京成', '新京成', '半蔵門線', '都営浅草', '東武スカイツリー'] },
  { id: 'tsukuba', areaCode: 4, stationLabel: 'つくば・研究学園・土浦・ひたち野うしく・茗荷谷', lineKeywords: ['つくばエクスプレス', '常磐線', '丸ノ内線'] },
  { id: 'chiba', areaCode: 4, stationLabel: '西千葉・みどり台・千葉・亥鼻・松戸', lineKeywords: ['総武線', '中央総武線', '京成千葉', '外房線', '千葉都市モノレール', '常磐線', '新京成'] },
  { id: 'ynu', areaCode: 4, stationLabel: '羽沢横浜国大・三ッ沢上町・和田町・横浜', lineKeywords: ['相鉄', 'ブルーライン', '東海道', '埼京'] },
  { id: 'tmu', areaCode: 4, stationLabel: '南大沢・京王堀之内・豊田・熊野前・田端', lineKeywords: ['京王相模原', '横浜線', '中央線', '日暮里・舎人', '東京さくらトラム', '山手線'] },
  { id: 'tufs', areaCode: 4, stationLabel: '多磨・飛田給・武蔵境・東府中', lineKeywords: ['西武多摩川', '京王線', '中央線'] },
  { id: 'ocha', areaCode: 4, stationLabel: '茗荷谷・護国寺・新大塚・大塚', lineKeywords: ['丸ノ内線', '有楽町線', '山手線'] },

  // 北海道・東北 (area 2, 3)
  { id: 'hokudai', areaCode: 2, stationLabel: '札幌・北12条・北18条・北24条・さっぽろ・桑園・五稜郭・函館', lineKeywords: ['函館線', '函館本線', '千歳線', '学園都市', '南北線', '東豊線', '函館市電'] },
  { id: 'tohoku', areaCode: 3, stationLabel: '川内・国際センター・青葉山・青葉通一番町・北四番丁・仙台', lineKeywords: ['東西線', '南北線', '東北本線', '仙山線'] },
  { id: 'tohokugakuin', areaCode: 3, stationLabel: '五橋・愛宕橋・仙台・あおば通', lineKeywords: ['南北線', '東西線', '東北本線', '仙石線'] },

  // 中部・北陸 (area 5)
  { id: 'nagoya', areaCode: 5, stationLabel: '名古屋大学・本山・八事日赤・鶴舞・ナゴヤドーム前矢田', lineKeywords: ['名城線', '東山線', '鶴舞線', '中央線', 'ゆとりーと'] },
  { id: 'kanazawa', areaCode: 5, stationLabel: '金沢・森本・野町・西金沢', lineKeywords: ['北陸新幹線', 'IRいしかわ', '北陸鉄道'] },
  { id: 'niigata', areaCode: 5, stationLabel: '新潟大学前・内野・寺尾・白山・新潟', lineKeywords: ['越後線', '信越', '白新線'] },
  { id: 'shinshu', areaCode: 5, stationLabel: '松本・北松本・長野・上田・伊那市', lineKeywords: ['篠ノ井線', '大糸線', '中央線', '中央本線', '信越', '北陸新幹線', 'しなの鉄道', '飯田線', '長野電鉄'] },
  { id: 'meijo', areaCode: 5, stationLabel: '塩釜口・植田・八事・ナゴヤドーム前矢田・大曽根', lineKeywords: ['鶴舞線', '名城線', '中央線', '名鉄瀬戸'] },
  { id: 'chukyo', areaCode: 5, stationLabel: '八事・いりなか・川名・浄水・貝津・豊田市', lineKeywords: ['名城線', '鶴舞線', '名鉄豊田', '愛知環状', '名鉄三河'] },

  // 中国・四国 (area 7)
  { id: 'hiroshima', areaCode: 7, stationLabel: '西条・東広島・八本松・広島・比治山橋・日赤病院前', lineKeywords: ['山陽本線', '山陽新幹線', '呉線', '広島電鉄'] },
  { id: 'okayama', areaCode: 7, stationLabel: '法界院・岡山・備前三門・清輝橋', lineKeywords: ['津山線', '山陽本線', '吉備線', '宇野線', '岡山電気軌道'] },

  // 九州・沖縄 (area 9)
  { id: 'kyushu', areaCode: 9, stationLabel: '九大学研都市・今宿・姪浜・博多・天神・馬出九大病院前・吉塚・大橋・大野城', lineKeywords: ['筑肥線', '空港線', '箱崎線', '鹿児島本線', '西鉄天神', '篠栗線'] },
  { id: 'kumamoto', areaCode: 9, stationLabel: '黒髪町・熊本・竜田口・通町筋・味噌天神前', lineKeywords: ['豊肥本線', '鹿児島本線', '熊本電鉄', '熊本市電'] },
  { id: 'kagoshima', areaCode: 9, stationLabel: '郡元・工学部前・唐湊・騎射場・中郡・宇宿・鹿児島中央', lineKeywords: ['鹿児島本線', '指宿枕崎', '鹿児島市電'] },
  { id: 'fukuoka', areaCode: 9, stationLabel: '福大前・七隈・梅林・薬院・天神南・博多', lineKeywords: ['七隈線', '西鉄天神', '鹿児島本線'] },
];

function stripTags(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseYahooAreaHtml(html: string): AreaRow[] {
  const rows: AreaRow[] = [];
  const tableRows = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)];
  for (const m of tableRows) {
    const inner = m[1];
    if (!inner.includes('/diainfo/')) continue;
    const tds = [...inner.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((td) => td[1]);
    if (tds.length < 3) continue;
    const hrefMatch = tds[0].match(/href=["']([^"']+)["']/i);
    const detailPath = hrefMatch?.[1] ?? '';
    const detailUrl = detailPath
      ? `https://transit.yahoo.co.jp${detailPath.startsWith('/') ? '' : '/'}${detailPath}`
      : 'https://transit.yahoo.co.jp/diainfo';
    const lineName = stripTags(tds[0]);
    const status = stripTags(tds[1]);
    const detail = stripTags(tds[2]);
    if (!lineName || !status) continue;
    rows.push({
      lineName,
      status,
      detail,
      detailUrl: isSafeTransitUrl(detailUrl) ? detailUrl : 'https://transit.yahoo.co.jp/diainfo',
    });
  }
  return rows;
}

function getJstClockLabel(): string {
  const jst = new Date(Date.now() + 9 * 3600_000);
  const hh = String(jst.getUTCHours()).padStart(2, '0');
  const mm = String(jst.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function isCommuteWindowJst(nowMs: number = Date.now()): boolean {
  const jst = new Date(nowMs + 9 * 3600_000);
  const mins = jst.getUTCHours() * 60 + jst.getUTCMinutes();
  // Covers the full weekday 07:00~21:30 JST peak schedule (morning, lunch, evening)
  return mins >= 7 * 60 && mins <= 21 * 60 + 30;
}

function normalizeTransitMatchText(input: string): string {
  return input
    .normalize('NFKC')
    .replace(/(?:線|駅)$/g, '')
    .replace(/[\s・\-]/g, '')
    .toLowerCase();
}

function doesTransitMatchFavorites(lineName: string, detail: string, keywords: string[]): boolean {
  if (keywords.length === 0) return false;
  const expanded = expandTransitKeywordsWithStations(keywords);
  const normLine = normalizeTransitMatchText(lineName);
  const normDetail = detail.normalize('NFKC').replace(/[\s・\-]/g, '').toLowerCase();
  const rawDetailLower = detail.normalize('NFKC').toLowerCase();
  return expanded.some((kw) => {
    const clean = kw.trim();
    if (!clean) return false;
    const normKw = normalizeTransitMatchText(clean);
    return (
      (normKw.length >= 2 &&
        (normLine.includes(normKw) ||
          (normLine.length >= 2 && normKw.includes(normLine)) ||
          normDetail.includes(normKw))) ||
      rawDetailLower.includes(clean.normalize('NFKC').toLowerCase())
    );
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: BASE_CORS_HEADERS });

  // Read-only live area transit check for client app & followed favorite lines (no DB writes)
  if (req.method === 'GET') {
    const urlObj = new URL(req.url);
    const areaParam = Number(urlObj.searchParams.get('area') ?? '6');
    const areaCode = Number.isInteger(areaParam) && areaParam >= 2 && areaParam <= 9 ? areaParam : 6;
    const areaUrl = AREA_URL(areaCode);
    if (!isSafeTransitUrl(areaUrl)) {
      return jsonResponse({ ok: false, error: 'Invalid area' }, 400);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8500);
    try {
      const resp = await fetch(areaUrl, {
        signal: controller.signal,
        headers: { 'User-Agent': 'Mozilla/5.0 KomaNaviTransitBot/12.0' },
      });
      if (!resp.ok) {
        return jsonResponse({ ok: false, error: 'Upstream unavailable' }, 502);
      }
      const html = await resp.text();
      const rows = parseYahooAreaHtml(html);
      const seen = new Set<string>();
      const troubles = rows.filter((r) => {
        if (!isRealTransitDisruption(r.status, r.detail)) return false;
        if (seen.has(r.lineName)) return false;
        seen.add(r.lineName);
        return true;
      });
      return jsonResponse(
        {
          ok: true,
          areaCode,
          checkedAtJst: getJstClockLabel(),
          troubles,
        },
        200
      );
    } catch (err) {
      return jsonResponse({ ok: false, error: String(err) }, 502);
    } finally {
      clearTimeout(timer);
    }
  }

  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'Method not allowed' }, 405);
  }

  const auth = await verifyInternalAdminAuth(req);
  if (!auth.ok) {
    return jsonResponse({ ok: false, code: 'UNAUTHORIZED', error: 'Unauthorized' }, 401);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const internalCronSecret = Deno.env.get('INTERNAL_CRON_SECRET') ?? '';
    const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });

    const body = (await req.json().catch(() => ({}))) as { universityIds?: string[] };
    const filterSet =
      Array.isArray(body?.universityIds) && body.universityIds.length > 0
        ? new Set(body.universityIds.map((x) => String(x).trim().toLowerCase()))
        : null;

    const targetProfiles = filterSet
      ? UNIVERSITY_TRANSIT_PROFILES.filter((p) => filterSet.has(p.id))
      : UNIVERSITY_TRANSIT_PROFILES;

    const areaCodes = Array.from(new Set(targetProfiles.map((p) => p.areaCode)));
    const areaRowsByCode = new Map<number, AreaRow[]>();

    await Promise.allSettled(
      areaCodes.map(async (code) => {
        const url = AREA_URL(code);
        if (!isSafeTransitUrl(url)) return;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 9000);
        try {
          const resp = await fetch(url, {
            signal: controller.signal,
            headers: { 'User-Agent': 'Mozilla/5.0 KomaNaviTransitBot/12.0' },
          });
          if (!resp.ok) return;
          const html = await resp.text();
          areaRowsByCode.set(code, parseYahooAreaHtml(html));
        } finally {
          clearTimeout(timer);
        }
      })
    );

    const todayJst = getJstDateString();
    const clockLabel = getJstClockLabel();
    const inCommuteHours = isCommuteWindowJst();
    let universitiesUpdated = 0;
    let totalNoticesWritten = 0;
    let disruptionAlertsCount = 0;
    let fannedOutNotifications = 0;
    let pushNotificationsAttempted = 0;
    let pushNotificationsSent = 0;

    const processProfile = async (profile: UniTransitProfile) => {
      const areaRows = areaRowsByCode.get(profile.areaCode) ?? [];
      if (areaRows.length === 0) return;

      const seenLines = new Set<string>();
      const troubleRows = areaRows.filter((r) => {
        if (!isRealTransitDisruption(r.status, r.detail)) return false;
        if (seenLines.has(r.lineName)) return false;
        seenLines.add(r.lineName);
        return true;
      });

      const matchedTroubles = inCommuteHours
        ? troubleRows.filter((r) =>
            profile.lineKeywords.some((kw) => r.lineName.includes(kw) || r.detail.includes(kw))
          )
        : [];

      // Clean previous auto-synced transit rows for this university before inserting fresh snapshot
      await admin
        .from('university_notices')
        .delete()
        .eq('university_id', profile.id)
        .eq('category', 'transit');

      const rowsToInsert: Array<{
        university_id: string;
        category: 'transit';
        is_important: boolean;
        title: string;
        body: string;
        source_url: string;
      }> = [];

      if (matchedTroubles.length > 0) {
        for (const t of matchedTroubles.slice(0, 12)) {
          disruptionAlertsCount += 1;
          rowsToInsert.push({
            university_id: profile.id,
            category: 'transit',
            is_important: true,
            title: `${t.lineName}：${t.status}`,
            body: `【運行異常】${t.lineName}（${t.status}） · ${t.detail}（${clockLabel}確認 / ${profile.stationLabel}周辺）`,
            source_url: t.detailUrl,
          });
        }
      } else {
        rowsToInsert.push({
          university_id: profile.id,
          category: 'transit',
          is_important: false,
          title: `${profile.stationLabel}周辺路線は平常運転（${clockLabel}確認）`,
          body: `最寄り交通機関（${profile.lineKeywords.slice(0, 6).join('・')}等）に遅延・運転見合わせは確認されていません。`,
          source_url: AREA_URL(profile.areaCode),
        });
      }

      const { error } = await admin.from('university_notices').insert(rowsToInsert);
      if (!error) {
        universitiesUpdated += 1;
        totalNoticesWritten += rowsToInsert.length;

        if (inCommuteHours && troubleRows.length > 0) {
          const favByUser = new Map<string, string[]>();
          const TOKEN_PAGE = 1000;
          for (let offset = 0; offset < 20_000; offset += TOKEN_PAGE) {
            const { data: tokenRows, error: tokenErr } = await admin
              .from('push_tokens')
              .select('user_id, favorite_stations, favorite_lines')
              .eq('university_id', profile.id)
              .range(offset, offset + TOKEN_PAGE - 1);
            if (tokenErr || !tokenRows || tokenRows.length === 0) break;
            for (const row of tokenRows as Array<{
              user_id?: string;
              favorite_stations?: string[] | null;
              favorite_lines?: string[] | null;
            }>) {
              if (!row.user_id) continue;
              const keywords = [
                ...(Array.isArray(row.favorite_stations) ? row.favorite_stations : []),
                ...(Array.isArray(row.favorite_lines) ? row.favorite_lines : []),
              ].filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
              if (keywords.length === 0) continue;
              const existing = favByUser.get(row.user_id) ?? [];
              favByUser.set(row.user_id, Array.from(new Set([...existing, ...keywords])));
            }
            if (tokenRows.length < TOKEN_PAGE) break;
          }

          if (favByUser.size > 0) {
            const notifRows = troubleRows.flatMap((alert) => {
              const matchedUsers: string[] = [];
              for (const [uid, keywords] of favByUser.entries()) {
                if (doesTransitMatchFavorites(alert.lineName, alert.detail || '', keywords)) {
                  matchedUsers.push(uid);
                }
              }
              const lineKey = alert.lineName.normalize('NFKC').trim().replace(/\s+/g, '');
              const copy = formatTransitPushCopy({
                lineName: alert.lineName,
                status: alert.status,
                detail: alert.detail || '',
                stationFallback: `${profile.stationLabel}周辺`,
                clock: clockLabel,
              });
              return matchedUsers.map((uid) => ({
                user_id: uid,
                kind: 'system',
                title: copy.title,
                body: copy.body,
                target_tab: 0,
                source_ref: `transit_notice_${todayJst}_${lineKey}`,
                extra_data: {
                  noticeKind: 'transit',
                  lineName: alert.lineName,
                },
              }));
            });
            if (notifRows.length > 0) {
              // Persist into in_app_notifications and dispatch FCM via send-push-notification
              const dispatchResult = await insertFreshInAppNotificationsAndDispatchPush({
                admin,
                supabaseUrl,
                serviceRoleKey,
                internalCronSecret,
                rows: notifRows,
                pushKind: 'transit_notice',
              });
              fannedOutNotifications += dispatchResult.insertedCount;
              pushNotificationsAttempted += dispatchResult.pushAttempted;
              pushNotificationsSent += dispatchResult.pushSent;
            }
          }
        }
      }
    };

    // Bounded parallelism instead of ~50 fully sequential DB round-trip chains (avoids the ~150s platform timeout).
    {
      const queue = [...targetProfiles];
      await Promise.all(
        Array.from({ length: 6 }, async () => {
          while (queue.length > 0) {
            const next = queue.shift();
            if (!next) break;
            try {
              await processProfile(next);
            } catch {
              logStructured('error', 'transit_profile_failed', {
                requestType: 'transit_sync', errorCode: 'TRANSIT_PROFILE_FAILED', count: 1,
              });
            }
          }
        })
      );
    }

    return jsonResponse(
      {
        ok: true,
        date: todayJst,
        checkedAtJst: clockLabel,
        areasFetched: areaRowsByCode.size,
        universitiesUpdated,
        totalNoticesWritten,
        disruptionAlertsCount,
        fannedOutNotifications,
        pushNotificationsAttempted,
        pushNotificationsSent,
      },
      200
    );
  } catch {
    logStructured('error', 'transit_sync_failed', {
      requestType: 'transit_sync', errorCode: 'TRANSIT_SYNC_FAILED', count: 1,
    });
    return jsonResponse({ ok: false, error: 'TRANSIT_SYNC_FAILED' }, 500);
  }
});
