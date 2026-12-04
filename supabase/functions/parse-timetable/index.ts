// Supabase Edge Function: Universal University Timetable Image Vision Parser
// Enforces 5 calls/day per user rate limit via public.consume_ai_daily_quota
// Deploy: npx supabase functions deploy parse-timetable
// Secrets: npx supabase secrets set GEMINI_API_KEY=... SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=...

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.46.1';
import { fetchGeminiGenerateContent } from '../_shared/gemini.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const DAILY_LIMIT = 5;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });

  try {
    const { imageDataUrl, userKey } = (await req.json()) as { imageDataUrl?: string; userKey?: string };
    const geminiKey = Deno.env.get('GEMINI_API_KEY') ?? '';
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

    if (!geminiKey || !imageDataUrl) {
      return new Response(JSON.stringify({ ok: false, courses: [], error: 'GEMINI_API_KEY または画像が不足しています。' }), {
        headers: { ...CORS, 'Content-Type': 'application/json' },
      });
    }

    // Enforce 5 calls/day per user rate limit
    if (supabaseUrl && serviceRoleKey) {
      const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });
      const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'anon';
      const key = (userKey ?? '').trim() || `ip:${ip}`;
      try {
        const { data: quota } = await admin.rpc('consume_ai_daily_quota', {
          p_user_key: key,
          p_feature: 'parse-timetable',
          p_daily_limit: DAILY_LIMIT,
        });
        if (quota && quota.allowed === false) {
          return new Response(
            JSON.stringify({
              ok: false,
              code: 'DAILY_LIMIT_EXCEEDED',
              courses: [],
              remaining: 0,
              error: `本日のAI利用上限（1日${DAILY_LIMIT}回）に達しました。マイページで自分のAPIキーを登録すると引き続き利用できます。`,
            }),
            { status: 429, headers: { ...CORS, 'Content-Type': 'application/json' } }
          );
        }
      } catch {
        // Allow if migration not yet applied
      }
    }

    const match = imageDataUrl.match(/^data:([^;]+);base64,(.+)$/);
    if (!match) {
      return new Response(JSON.stringify({ ok: false, courses: [] }), {
        headers: { ...CORS, 'Content-Type': 'application/json' },
      });
    }

    const [, mimeType, base64Data] = match;
    const prompt = `この大学時間割スクリーンショットを読み取り、各講義スロットをJSONで返してください。
形式:
{"courses":[{"day":0,"period":1,"name":"講義名","room":"教室","prof":"担当教員","credits":2,"category":"教養|外国語|専門必修|専門選択|自由","colorIdx":0}]}
ルール: dayは月=0,火=1,水=2,木=3,金=4。periodは1..5。不明な教室は"未定"、教員は"担当教員"。`;

    const aiResult = await fetchGeminiGenerateContent(
      geminiKey,
      {
        contents: [
          {
            parts: [
              { text: prompt },
              { inlineData: { mimeType, data: base64Data } },
            ],
          },
        ],
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.05,
          maxOutputTokens: 2048,
        },
      },
      ['gemini-3.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-3.6-flash'],
      { fastTier: true }
    );

    if (!aiResult.ok) {
      return new Response(
        JSON.stringify({
          ok: false,
          courses: [],
          error: `時間割AI解析エラー (HTTP ${aiResult.status}): しばらくしてから再試行してください。`,
        }),
        { status: 502, headers: { ...CORS, 'Content-Type': 'application/json' } }
      );
    }

    const aiJson = aiResult.json as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    const raw = aiJson.candidates?.[0]?.content?.parts?.[0]?.text ?? '{}';
    const parsed = JSON.parse(raw.replace(/```json\s*|```/gi, '').trim()) as { courses?: unknown[] };
    return new Response(
      JSON.stringify({ ok: true, model: aiResult.model, courses: Array.isArray(parsed.courses) ? parsed.courses : [] }),
      { headers: { ...CORS, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, courses: [], error: String(err) }), {
      status: 500,
      headers: { ...CORS, 'Content-Type': 'application/json' },
    });
  }
});
