// Supabase Edge Function: sync-transit-notices (v12.0 Hardened Admin Function)
// Fetches live Japanese rail disruption info by region from Yahoo! Transit (`transit.yahoo.co.jp/diainfo/area/{2..9}`),
// matches lines near each supported university campus, and updates `public.university_notices` (`category = 'transit'`).
// Auth: Requires timing-safe match of SUPABASE_SERVICE_ROLE_KEY (Bearer) or X-Internal-Secret (INTERNAL_CRON_SECRET)
// Deploy: npx supabase functions deploy sync-transit-notices --no-verify-jwt

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.46.1';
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
  { id: 'ritsumei', areaCode: 6, stationLabel: '北野白梅町・南草津・JR茨木', lineKeywords: ['嵯峨野線', '山陰本線', '嵐電', '京福', 'JR京都線', '琵琶湖線', '草津線', '阪急京都'] },
  { id: 'doshisha', areaCode: 6, stationLabel: '今出川・興戸・同志社前', lineKeywords: ['烏丸線', '近鉄京都', '学研都市', 'JR京都線', '京阪'] },
  { id: 'kwangaku', areaCode: 6, stationLabel: '甲東園・仁川・新三田', lineKeywords: ['阪急今津', '阪急神戸', 'JR宝塚'] },
  { id: 'kansai', areaCode: 6, stationLabel: '関大前・千里山', lineKeywords: ['阪急千里', '阪急京都', '堺筋線', 'JR京都線', '大阪メトロ'] },
  { id: 'kyoto', areaCode: 6, stationLabel: '出町柳・東山', lineKeywords: ['京阪', '叡山', '烏丸線', '京都市営東西'] },
  { id: 'osaka', areaCode: 6, stationLabel: '阪大病院前・石橋阪大前・箕面船場阪大前', lineKeywords: ['大阪モノレール', '阪急宝塚', '阪急千里', '北大阪急行'] },
  { id: 'kobe', areaCode: 6, stationLabel: '六甲・六甲道', lineKeywords: ['阪急神戸', 'JR神戸', '阪神'] },
  { id: 'kindai', areaCode: 6, stationLabel: '長瀬・八戸ノ里', lineKeywords: ['近鉄大阪', '近鉄奈良', 'おおさか東'] },
  { id: 'ryukoku', areaCode: 6, stationLabel: '龍谷大前深草・瀬田', lineKeywords: ['京阪', 'JR奈良', '琵琶湖線'] },
  { id: 'kyotosangyo', areaCode: 6, stationLabel: '上賀茂神社前・国際会館', lineKeywords: ['烏丸線', '叡山'] },
  { id: 'konan', areaCode: 6, stationLabel: '摂津本山・岡本', lineKeywords: ['JR神戸', '阪急神戸'] },

  // 関東 (area 4)
  { id: 'utokyo', areaCode: 4, stationLabel: '本郷三丁目・東大前・駒場東大前', lineKeywords: ['丸ノ内線', '南北線', '井の頭線', '大江戸線', '千代田線'] },
  { id: 'isct', areaCode: 4, stationLabel: '大岡山・すずかけ台', lineKeywords: ['東急目黒', '東急大井町', '田園都市'] },
  { id: 'hitotsubashi', areaCode: 4, stationLabel: '国立・小平', lineKeywords: ['中央線', '中央総武線', '南武線', '西武多摩湖'] },
  { id: 'waseda', areaCode: 4, stationLabel: '早稲田・高田馬場・西早稲田', lineKeywords: ['東西線', '山手線', '都電荒川', '東京さくらトラム', '副都心線', '西武新宿'] },
  { id: 'sophia', areaCode: 4, stationLabel: '四ツ谷', lineKeywords: ['中央線', '中央総武線', '総武線', '丸ノ内線', '南北線'] },
  { id: 'tus', areaCode: 4, stationLabel: '飯田橋・金町・運河', lineKeywords: ['中央総武線', '総武線', '東西線', '常磐線', '東武アーバン'] },
  { id: 'icu', areaCode: 4, stationLabel: '武蔵境・三鷹', lineKeywords: ['中央線', '中央総武線', '西武多摩川'] },
  { id: 'meiji', areaCode: 4, stationLabel: '御茶ノ水・明大前・生田', lineKeywords: ['中央線', '中央総武線', '総武線', '京王線', '井の頭線', '小田急'] },
  { id: 'aogaku', areaCode: 4, stationLabel: '表参道・渋谷・淵野辺', lineKeywords: ['銀座線', '半蔵門線', '山手線', '横浜線'] },
  { id: 'rikkyo', areaCode: 4, stationLabel: '池袋・志木', lineKeywords: ['山手線', '東武東上', '西武池袋', '丸ノ内線', '副都心線'] },
  { id: 'chuo', areaCode: 4, stationLabel: '中央大学・明星大学・後楽園', lineKeywords: ['多摩都市モノレール', '京王', '丸ノ内線', '南北線'] },
  { id: 'hosei', areaCode: 4, stationLabel: '市ケ谷・西八王子・東小金井', lineKeywords: ['中央線', '中央総武線', '総武線', '有楽町線', '都営新宿'] },
  { id: 'gakushuin', areaCode: 4, stationLabel: '目白', lineKeywords: ['山手線', '副都心線'] },
  { id: 'nihon', areaCode: 4, stationLabel: '水道橋・桜上水・津田沼', lineKeywords: ['中央総武線', '総武線', '京王線', '都営三田'] },
  { id: 'toyo', areaCode: 4, stationLabel: '白山・千石・朝霞台', lineKeywords: ['都営三田', '南北線', '東武東上'] },
  { id: 'komazawa', areaCode: 4, stationLabel: '駒沢大学', lineKeywords: ['田園都市'] },
  { id: 'senshu', areaCode: 4, stationLabel: '神保町・向ヶ丘遊園', lineKeywords: ['都営新宿', '都営三田', '半蔵門線', '小田急'] },
  { id: 'teikyo', areaCode: 4, stationLabel: '高幡不動・十条', lineKeywords: ['京王線', '多摩都市モノレール', '埼京線'] },
  { id: 'meijigakuin', areaCode: 4, stationLabel: '白金台・戸塚', lineKeywords: ['南北線', '都営三田', '都営浅草', '東海道'] },
  { id: 'seikei', areaCode: 4, stationLabel: '吉祥寺', lineKeywords: ['中央線', '中央総武線', '井の頭線'] },
  { id: 'kokugakuin', areaCode: 4, stationLabel: '渋谷・たまプラーザ', lineKeywords: ['山手線', '東急東横', '田園都市'] },
  { id: 'shibaura', areaCode: 4, stationLabel: '豊洲・東大宮', lineKeywords: ['有楽町線', 'ゆりかもめ', '宇都宮線'] },
  { id: 'chibatech', areaCode: 4, stationLabel: '津田沼・新習志野', lineKeywords: ['総武線', '中央総武線', '京葉線', '京成本線'] },
  { id: 'tsukuba', areaCode: 4, stationLabel: 'つくば', lineKeywords: ['つくばエクスプレス', '常磐線'] },
  { id: 'chiba', areaCode: 4, stationLabel: '西千葉・亥鼻', lineKeywords: ['総武線', '中央総武線', '京成千葉'] },
  { id: 'ynu', areaCode: 4, stationLabel: '羽沢横浜国大・三ツ沢上町', lineKeywords: ['相鉄', 'ブルーライン', '東海道'] },
  { id: 'tmu', areaCode: 4, stationLabel: '南大沢・日野', lineKeywords: ['京王相模原', '中央線'] },
  { id: 'tufs', areaCode: 4, stationLabel: '多磨', lineKeywords: ['西武多摩川', '京王線'] },
  { id: 'ocha', areaCode: 4, stationLabel: '茗荷谷・護国寺', lineKeywords: ['丸ノ内線', '有楽町線'] },

  // 北海道・東北 (area 2, 3)
  { id: 'hokudai', areaCode: 2, stationLabel: '札幌・北12条・北18条', lineKeywords: ['函館線', '千歳線', '南北線', '東豊線'] },
  { id: 'tohoku', areaCode: 3, stationLabel: '川内・青葉山・北四番丁', lineKeywords: ['東西線', '南北線', '東北本線', '仙山線'] },
  { id: 'tohokugakuin', areaCode: 3, stationLabel: '五橋・仙台', lineKeywords: ['南北線', '東西線', '東北本線', '仙石線'] },

  // 中部・北陸 (area 5)
  { id: 'nagoya', areaCode: 5, stationLabel: '名古屋大学・本山', lineKeywords: ['名城線', '東山線', '中央線'] },
  { id: 'kanazawa', areaCode: 5, stationLabel: '金沢', lineKeywords: ['北陸新幹線', 'IRいしかわ', '北陸線'] },
  { id: 'niigata', areaCode: 5, stationLabel: '新潟大学前', lineKeywords: ['越後線', '信越線'] },
  { id: 'shinshu', areaCode: 5, stationLabel: '松本・長野', lineKeywords: ['篠ノ井線', '大糸線', '中央線'] },
  { id: 'meijo', areaCode: 5, stationLabel: '塩釜口・ナゴヤドーム前矢田', lineKeywords: ['鶴舞線', '名城線'] },
  { id: 'chukyo', areaCode: 5, stationLabel: '八事・浄水', lineKeywords: ['名城線', '鶴舞線', '名鉄豊田'] },

  // 中国・四国 (area 7)
  { id: 'hiroshima', areaCode: 7, stationLabel: '西条・広島', lineKeywords: ['山陽本線', '呉線', '可部線'] },
  { id: 'okayama', areaCode: 7, stationLabel: '法界院・岡山', lineKeywords: ['津山線', '山陽本線', '瀬戸大橋'] },

  // 九州・沖縄 (area 9)
  { id: 'kyushu', areaCode: 9, stationLabel: '九大学研都市・箱崎九大前', lineKeywords: ['筑肥線', '空港線', '箱崎線', '鹿児島本線'] },
  { id: 'kumamoto', areaCode: 9, stationLabel: '黒髪町・熊本', lineKeywords: ['豊肥本線', '鹿児島本線', '熊本電鉄'] },
  { id: 'kagoshima', areaCode: 9, stationLabel: '唐湊・郡元', lineKeywords: ['鹿児島本線', '指宿枕崎', '鹿児島市電'] },
  { id: 'fukuoka', areaCode: 9, stationLabel: '福大前', lineKeywords: ['七隈線', '鹿児島本線', '西鉄天神'] },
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

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: BASE_CORS_HEADERS });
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
    let universitiesUpdated = 0;
    let totalNoticesWritten = 0;
    let disruptionAlertsCount = 0;
    let fannedOutNotifications = 0;

    for (const profile of targetProfiles) {
      const areaRows = areaRowsByCode.get(profile.areaCode) ?? [];
      if (areaRows.length === 0) continue;

      const seenLines = new Set<string>();
      const troubleRows = areaRows.filter((r) => {
        if (r.status.includes('平常運転') || r.status.includes('情報はありません')) return false;
        if (seenLines.has(r.lineName)) return false;
        seenLines.add(r.lineName);
        return true;
      });

      const matchedTroubles = troubleRows.filter((r) =>
        profile.lineKeywords.some((kw) => r.lineName.includes(kw) || r.detail.includes(kw))
      );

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
        for (const t of matchedTroubles.slice(0, 3)) {
          disruptionAlertsCount += 1;
          rowsToInsert.push({
            university_id: profile.id,
            category: 'transit',
            is_important: true,
            title: `${t.lineName}：${t.status}`,
            body: `最寄り（${profile.stationLabel}周辺）利用路線の運行情報（${clockLabel}時点）: ${t.detail}`,
            source_url: t.detailUrl,
          });
        }
      } else {
        rowsToInsert.push({
          university_id: profile.id,
          category: 'transit',
          is_important: false,
          title: `${profile.stationLabel}周辺路線は平常運転（${clockLabel}確認）`,
          body: `最寄り交通機関（${profile.lineKeywords.slice(0, 4).join('・')}等）に遅延・運転見合わせは確認されていません。`,
          source_url: AREA_URL(profile.areaCode),
        });
      }

      const { error } = await admin.from('university_notices').insert(rowsToInsert);
      if (!error) {
        universitiesUpdated += 1;
        totalNoticesWritten += rowsToInsert.length;

        if (matchedTroubles.length > 0) {
          const { data: uniUsers } = await admin
            .from('users')
            .select('id')
            .eq('university_id', profile.id)
            .limit(500);
          const userIds = (uniUsers ?? []).map((u: { id: string }) => u.id).filter(Boolean);
          if (userIds.length > 0) {
            const topAlert = matchedTroubles[0];
            const notifRows = userIds.map((uid: string) => ({
              user_id: uid,
              kind: 'system',
              title: `【交通遅延】${topAlert.lineName}：${topAlert.status}`,
              body: `${profile.stationLabel}周辺：${topAlert.detail}`,
              target_tab: 0,
              source_ref: `transit_${todayJst}_${topAlert.lineName}`,
            }));
            const { error: notifErr } = await admin
              .from('in_app_notifications')
              .upsert(notifRows, { onConflict: 'user_id,source_ref', ignoreDuplicates: true });
            if (!notifErr) fannedOutNotifications += notifRows.length;
          }
        }
      }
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
      },
      200
    );
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err) }, 500);
  }
});
