// Supabase Edge Function: sync-cancel-notices
// Polls public university cancellation/makeup RSS or JSON feeds and upserts into university_cancel_notices
// Deploy: npx supabase functions deploy sync-cancel-notices

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.46.1';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

interface FeedSource {
  universityId: string;
  url: string;
}

const DEFAULT_FEEDS: FeedSource[] = [
  { universityId: 'ritsumeikan', url: 'https://www.ritsumei.ac.jp/rss/news.xml' },
  { universityId: 'doshisha', url: 'https://www.doshisha.ac.jp/rss/news.xml' },
  { universityId: 'waseda', url: 'https://www.waseda.jp/top/feed' },
];

function extractNoticesFromXml(xml: string): Array<{ title: string; link: string; noticeType: 'cancelled' | 'makeup' | 'room_change' }> {
  const items: Array<{ title: string; link: string; noticeType: 'cancelled' | 'makeup' | 'room_change' }> = [];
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
    }
  }
  return items;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });

    const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
    const feeds: FeedSource[] = Array.isArray(body?.feeds) && body.feeds.length > 0 ? body.feeds : DEFAULT_FEEDS;
    const today = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);

    let upserted = 0;
    for (const feed of feeds) {
      try {
        const resp = await fetch(feed.url, { headers: { 'User-Agent': 'KomaNaviBot/1.0' } });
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
              source_url: item.link || feed.url,
            },
            { onConflict: 'university_id,course_title,target_date,period' }
          );
          if (!error) upserted += 1;
        }
      } catch {
        // skip unreachable feed
      }
    }

    return new Response(JSON.stringify({ ok: true, date: today, feedsChecked: feeds.length, upserted }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, error: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
