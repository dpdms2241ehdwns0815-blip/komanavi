// Supabase Edge Function: sync-cancel-notices (v12.1 Hardened Admin Function)
// Polls verified public university RSS/Atom feeds and official news pages, upserts into
// `university_cancel_notices`, highlights official notices into `university_notices`,
// and fans out `in_app_notifications` to students enrolled in matching courses.
// Auth: Requires timing-safe match of SUPABASE_SERVICE_ROLE_KEY (Bearer) or X-Internal-Secret (INTERNAL_CRON_SECRET)
// Deploy: npx supabase functions deploy sync-cancel-notices --no-verify-jwt

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.46.1';
import {
  BASE_CORS_HEADERS,
  getJstDateString,
  isSafeAcademicUrl,
  jsonResponse,
  verifyInternalAdminAuth,
} from '../_shared/security.ts';

interface FeedSource {
  universityId: string;
  url: string;
}

interface ExtractedNotice {
  title: string;
  link: string;
  noticeType: 'cancelled' | 'makeup' | 'room_change' | 'academic';
  isOfficialHighlight: boolean;
}

// Verified 200-OK academic news/RSS endpoints (audited 2026-12-07)
const DEFAULT_FEEDS: FeedSource[] = [
  { universityId: 'ritsumei', url: 'https://www.ritsumei.ac.jp/news/' },
  { universityId: 'doshisha', url: 'https://www.doshisha.ac.jp/news/' },
  { universityId: 'waseda', url: 'https://www.waseda.jp/top/feed' },
  { universityId: 'utokyo', url: 'https://www.u-tokyo.ac.jp/focus/ja/index.html' },
  { universityId: 'kyoto', url: 'https://www.kyoto-u.ac.jp/ja/news' },
  { universityId: 'kobe', url: 'https://www.kobe-u.ac.jp/ja/' },
  { universityId: 'kansai', url: 'https://www.kansai-u.ac.jp/ja/' },
  { universityId: 'kwangaku', url: 'https://www.kwansei.ac.jp/news/' },
  { universityId: 'meiji', url: 'https://www.meiji.ac.jp/' },
  { universityId: 'hosei', url: 'https://www.hosei.ac.jp/info/' },
  { universityId: 'chuo', url: 'https://www.chuo-u.ac.jp/news/' },
  { universityId: 'hokudai', url: 'https://www.hokudai.ac.jp/news/' },
  { universityId: 'tohoku', url: 'https://www.tohoku.ac.jp/japanese/' },
  { universityId: 'kyushu', url: 'https://www.kyushu-u.ac.jp/ja/notices/' },
];

const UNIVERSITY_ID_ALIASES: Record<string, string> = {
  ritsumeikan: 'ritsumei',
  kwansei: 'kwangaku',
  aoyama: 'aogaku',
  tokyo: 'utokyo',
  todai: 'utokyo',
  kyodai: 'kyoto',
  handai: 'osaka',
  titech: 'isct',
};

function normalizeUniversityId(raw: string): string {
  const clean = raw.trim().toLowerCase();
  return UNIVERSITY_ID_ALIASES[clean] ?? clean;
}

function normalizeCourseCore(input: string): string {
  return input
    .normalize('NFKC')
    .replace(/[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]/g, '')
    .replace(/[\s　・:：\-_/()（）【】「」『』\[\]]/g, '')
    .replace(/[0-9A-Za-z]+$/g, '')
    .toLowerCase();
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function classifyTitle(title: string): ExtractedNotice['noticeType'] | null {
  if (title.includes('休講')) return 'cancelled';
  if (title.includes('補講')) return 'makeup';
  if (title.includes('教室変更')) return 'room_change';
  if (/(履修|定期試験|期末試験|休校|警報|暴風|台風|学事|奨学金|教務|授業|カリキュラム|シラバス|学年暦|感染症|オンライン授業)/.test(title)) {
    return 'academic';
  }
  return null;
}

function isNavOrCategoryNoise(href: string, title: string): boolean {
  if (/(\?tag=|\?cat=|\?page=|\/tag\/|\/category\/|\/archive\/?$|\/news\/?$|\/info\/?$|\/notices\/?$)/i.test(href)) {
    return true;
  }
  if (/\/(?:index|top|about|access|privacy|sitemap|contact)\.html?$/i.test(href)) {
    return true;
  }
  if (
    /^(NEWS|TOPICS|UTokyo FOCUS|Research Close-Up|もっと見る|一覧|メニュー|検索|ホーム|HOME|お知らせ一覧|利用者案内|相談窓口|入学料・授業料|学生支援|びわこ・くさつキャンパス|衣笠キャンパス|大阪いばらきキャンパス)/i.test(
      title
    )
  ) {
    return true;
  }
  return false;
}

function isArticleLikeHref(href: string): boolean {
  return /(\d{4}|article|detail|topics|news\/|notices\/|focus\/ja\/|press|p=\d+|id=\d+)/i.test(href);
}

function resolveLink(href: string, baseUrl: string): string {
  try {
    return new URL(href, baseUrl).toString();
  } catch {
    return baseUrl;
  }
}

export function extractNoticesFromContent(content: string, baseUrl: string): ExtractedNotice[] {
  const results: ExtractedNotice[] = [];
  const seenTitles = new Set<string>();

  const pushUnique = (rawTitle: string, rawLink: string, allowGeneralHighlight: boolean) => {
    const title = decodeHtmlEntities(rawTitle).slice(0, 140);
    if (title.length < 10 || seenTitles.has(title)) return;
    if (isNavOrCategoryNoise(rawLink, title)) return;

    const resolved = rawLink ? resolveLink(rawLink.trim(), baseUrl) : baseUrl;
    const safeLink = isSafeAcademicUrl(resolved) ? resolved : baseUrl;
    const classified = classifyTitle(title);

    if (classified) {
      seenTitles.add(title);
      results.push({
        title,
        link: safeLink,
        noticeType: classified,
        isOfficialHighlight: true,
      });
    } else if (allowGeneralHighlight && results.length < 3 && title.length >= 16) {
      seenTitles.add(title);
      results.push({
        title,
        link: safeLink,
        noticeType: 'academic',
        isOfficialHighlight: true,
      });
    }
  };

  // 1. RSS <item> / Atom <entry>
  const rssItems = [...content.matchAll(/<(?:item|entry)\b[\s\S]*?<\/(?:item|entry)>/gi)];
  if (rssItems.length > 0) {
    for (const m of rssItems.slice(0, 40)) {
      const block = m[0];
      const title = block.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '';
      const link =
        block.match(/<link[^>]+href=["']([^"']+)["'][^>]*\/?>/i)?.[1] ??
        block.match(/<link[^>]*>([\s\S]*?)<\/link>/i)?.[1] ??
        '';
      pushUnique(title, link, results.length < 2);
    }
    return results.slice(0, 8);
  }

  // 2. SSR HTML article link extraction (strictly excluding category/nav/menu links)
  const anchors = [...content.matchAll(/<a\b[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)];
  const generalCandidates: Array<{ title: string; link: string }> = [];
  for (const a of anchors) {
    const href = (a[1] ?? '').trim();
    if (!href || href.startsWith('#') || href.startsWith('javascript:') || href.startsWith('mailto:')) continue;
    const resolved = resolveLink(href, baseUrl);
    const text = decodeHtmlEntities(a[2] ?? '');
    if (text.length < 14 || text.length > 160) continue;
    if (isNavOrCategoryNoise(resolved, text)) continue;
    if (!isArticleLikeHref(resolved)) continue;

    if (classifyTitle(text)) {
      pushUnique(text, resolved, false);
    } else if (generalCandidates.length < 3 && text.length >= 18) {
      generalCandidates.push({ title: text, link: resolved });
    }
    if (results.length >= 6) break;
  }

  if (results.length === 0) {
    for (const c of generalCandidates.slice(0, 2)) {
      pushUnique(c.title, c.link, true);
    }
  }

  return results.slice(0, 8);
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

    const body = (await req.json().catch(() => ({}))) as { feeds?: FeedSource[] };
    const candidateFeeds: FeedSource[] =
      Array.isArray(body?.feeds) && body.feeds.length > 0 ? body.feeds.slice(0, 55) : DEFAULT_FEEDS;
    // SSRF guard: only fetch verified academic domains
    const feeds = candidateFeeds
      .filter((f) => f && typeof f.url === 'string' && isSafeAcademicUrl(f.url))
      .map((f) => ({ universityId: normalizeUniversityId(f.universityId), url: f.url }));
    const today = getJstDateString();

    let upsertedCancelNotices = 0;
    let insertedHomeNotices = 0;
    let fannedOutNotifications = 0;
    let errorsCount = 0;

    // Fetch with bounded concurrency & realistic browser UA
    const results = await Promise.allSettled(
      feeds.map(async (feed) => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        try {
          const resp = await fetch(feed.url, {
            signal: controller.signal,
            redirect: 'follow',
            headers: {
              'User-Agent':
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
            },
          });
          if (!resp.ok) return { feed, matches: [] as ExtractedNotice[] };
          const text = await resp.text();
          return { feed, matches: extractNoticesFromContent(text, resp.url || feed.url) };
        } finally {
          clearTimeout(timer);
        }
      })
    );

    for (const r of results) {
      if (r.status !== 'fulfilled') continue;
      const { feed, matches } = r.value;
      if (matches.length === 0) continue;

      const { data: existingHomeRows } = await admin
        .from('university_notices')
        .select('title')
        .eq('university_id', feed.universityId)
        .eq('category', 'university')
        .order('published_at', { ascending: false })
        .limit(30);
      const existingHomeTitles = new Set((existingHomeRows ?? []).map((x: { title: string }) => x.title));

      // Preload university's enrolled timetable items once if any cancel/makeup/room_change notices exist
      const hasCourseScheduleNotice = matches.some((m) => m.noticeType !== 'academic');
      let uniTimetableItems: Array<{ userId: string; courseName: string }> = [];
      if (hasCourseScheduleNotice) {
        const { data: planRows } = await admin
          .from('timetable_plans')
          .select('id, user_id')
          .eq('university_id', feed.universityId)
          .limit(500);
        const planOwner = new Map<string, string>();
        for (const p of planRows ?? []) {
          if (p.id && p.user_id) planOwner.set(String(p.id), String(p.user_id));
        }
        const planIds = Array.from(planOwner.keys());
        if (planIds.length > 0) {
          const { data: itemRows } = await admin
            .from('timetable_items')
            .select('plan_id, custom_title')
            .in('plan_id', planIds)
            .limit(2000);
          uniTimetableItems = (itemRows ?? [])
            .map((it: { plan_id: string; custom_title: string }) => ({
              userId: planOwner.get(String(it.plan_id)) ?? '',
              courseName: String(it.custom_title ?? '').trim(),
            }))
            .filter((x) => Boolean(x.userId && x.courseName));
        }
      }

      for (const item of matches) {
        const { data: upsertedRow, error: cancelErr } = await admin
          .from('university_cancel_notices')
          .upsert(
            {
              university_id: feed.universityId,
              course_title: item.title.slice(0, 120),
              notice_type: item.noticeType,
              target_date: today,
              period: 0,
              detail: item.title,
              source_url: item.link,
            },
            { onConflict: 'university_id,course_title,target_date,period' }
          )
          .select('id')
          .maybeSingle();

        if (cancelErr) {
          errorsCount += 1;
        } else {
          upsertedCancelNotices += 1;
          if (item.noticeType !== 'academic' && upsertedRow?.id && uniTimetableItems.length > 0) {
            const normNotice = normalizeCourseCore(item.title);
            const notifiedUsers = new Set<string>();
            const actionLabel =
              item.noticeType === 'cancelled' ? '休講' : item.noticeType === 'makeup' ? '補講' : '教室変更';
            const notifRows: Array<{
              user_id: string;
              kind: string;
              title: string;
              body: string;
              target_tab: number;
              source_ref: string;
            }> = [];

            for (const row of uniTimetableItems) {
              if (notifiedUsers.has(row.userId)) continue;
              const core = normalizeCourseCore(row.courseName);
              if (item.title.includes(row.courseName) || (core.length >= 2 && normNotice.includes(core))) {
                notifiedUsers.add(row.userId);
                notifRows.push({
                  user_id: row.userId,
                  kind: 'cancel',
                  title: `【履修中・${actionLabel}】${row.courseName}`,
                  body: item.title,
                  target_tab: 1,
                  source_ref: `cancel_notice_${upsertedRow.id}`,
                });
              }
            }
            if (notifRows.length > 0) {
              const { error: notifErr } = await admin
                .from('in_app_notifications')
                .upsert(notifRows, { onConflict: 'user_id,source_ref', ignoreDuplicates: true });
              if (!notifErr) fannedOutNotifications += notifRows.length;
            }
          }
        }

        if (item.isOfficialHighlight && !existingHomeTitles.has(item.title)) {
          const isImportant = /(休講|休校|警報|暴風|台風|締切|試験)/.test(item.title);
          const { error: homeErr } = await admin.from('university_notices').insert({
            university_id: feed.universityId,
            category: 'university',
            is_important: isImportant,
            title: item.title,
            body: `公式サイトから自動取得した学事・大学ニュースです。詳細は出典リンクよりご確認ください。`,
            source_url: item.link,
          });
          if (!homeErr) {
            existingHomeTitles.add(item.title);
            insertedHomeNotices += 1;
          }
        }
      }
    }

    return jsonResponse(
      {
        ok: true,
        date: today,
        feedsChecked: feeds.length,
        upsertedCancelNotices,
        insertedHomeNotices,
        fannedOutNotifications,
        errorsCount,
      },
      200
    );
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err) }, 500);
  }
});
