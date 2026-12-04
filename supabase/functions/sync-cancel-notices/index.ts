// Supabase Edge Function: sync-cancel-notices (v11.0 Hardened Admin Function)
// Polls public university cancellation/makeup RSS or JSON feeds and upserts into university_cancel_notices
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

const DEFAULT_FEEDS: FeedSource[] = [
  { universityId: 'ritsumeikan', url: 'https://www.ritsumei.ac.jp/rss/news.xml' },
  { universityId: 'doshisha', url: 'https://www.doshisha.ac.jp/rss/news.xml' },
  { universityId: 'waseda', url: 'https://www.waseda.jp/top/feed' },
];

function extractNoticesFromXml(
  xml: string
): Array<{ title: string; link: string; noticeType: 'cancelled' | 'makeup' | 'room_change' | 'academic' }> {
  const items: Array<{ title: string; link: string; noticeType: 'cancelled' | 'makeup' | 'room_change' | 'academic' }> = [];
  const itemMatches = xml.matchAll(/<item[\s\S]*?<\/item>/gi);
  for (const m of itemMatches) {
    const block = m[0];
    const title = (block.match(/<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i)?.[1] ?? '').trim();
    const link = (block.match(/<link>([\s\S]*?)<\/link>/i)?.[1] ?? '').trim();
    if (!title) continue;
    if (title.includes('休講')) {
      items.push({ title, link, noticeType: 'cancelled' });
    } else if (title.includes('補講')) {
      items.push({ title, link, noticeType: 'makeup' });
    } else if (title.includes('教室変更')) {
      items.push({ title, link, noticeType: 'room_change' });
    } else if (/(履修|定期試験|期末試験|休校|警報|学事|奨学金|教務)/.test(title)) {
      items.push({ title, link, noticeType: 'academic' });
    }
  }
  return items;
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
      Array.isArray(body?.feeds) && body.feeds.length > 0 ? body.feeds.slice(0, 50) : DEFAULT_FEEDS;
    // SSRF guard: only fetch verified academic domains
    const feeds = candidateFeeds.filter((f) => f && typeof f.url === 'string' && isSafeAcademicUrl(f.url));
    const today = getJstDateString();

    let upserted = 0;
    for (const feed of feeds) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        const resp = await fetch(feed.url, {
          signal: controller.signal,
          redirect: 'manual',
          headers: { 'User-Agent': 'KomaNaviBot/11.0' },
        });
        clearTimeout(timer);
        if (!resp.ok) continue;
        const xml = await resp.text();
        const matches = extractNoticesFromXml(xml);
        for (const item of matches) {
          const { error } = await admin.from('university_cancel_notices').upsert(
            {
              university_id: feed.universityId,
              course_title: item.title.slice(0, 120),
              notice_type: item.noticeType,
              target_date: today,
              period: 0,
              detail: item.title,
              source_url: item.link && isSafeAcademicUrl(item.link) ? item.link : feed.url,
            },
            { onConflict: 'university_id,course_title,target_date,period' }
          );
          if (!error) upserted += 1;
        }
      } catch {
        // skip unreachable feed
      }
    }

    return jsonResponse({ ok: true, date: today, feedsChecked: feeds.length, upserted }, 200);
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err) }, 500);
  }
});
