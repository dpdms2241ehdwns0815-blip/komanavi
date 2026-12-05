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
              error: `本日のAI利用上限（1日${DAILY_LIMIT}回）に達しました。自分の無料Geminiキーを設定すると回数制限なし・高精度分析が利用できます。`,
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
    const prompt = [
      '日本の大学履修時間割画像から講義セルをJSONで抽出してください。',
      'day: 0=月,1=火,2=水,3=木,4=金,5=土 / period: 1..6 / 連続コマはspanPeriods=2..4。',
      '折り返された科目名は1つのraw_titleに連結し、教員はraw_professor、教室はraw_room、科目コードはraw_codeに分離。',
    ].join('\n');

    const responseSchema = {
      type: 'object',
      properties: {
        courses: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              day: { type: 'integer', minimum: 0, maximum: 5 },
              period: { type: 'integer', minimum: 1, maximum: 6 },
              spanPeriods: { type: 'integer', minimum: 1, maximum: 4 },
              raw_title: { type: 'string' },
              raw_professor: { type: 'string' },
              raw_room: { type: 'string' },
              raw_code: { type: 'string' },
              credits: { type: 'integer', minimum: 1, maximum: 6 },
            },
            required: ['day', 'period', 'raw_title'],
          },
        },
      },
      required: ['courses'],
    };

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
          responseSchema,
          temperature: 0,
          maxOutputTokens: 4096,
        },
      },
      ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite'],
      { fastTier: true, strictModelList: true, fallbackOn404: true, timeoutMs: 9000 }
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
    const cleaned = raw.replace(/```json\s*|```/gi, '').trim();
    let parsed: { courses?: Array<Record<string, unknown>> } = {};
    try {
      parsed = JSON.parse(cleaned) as { courses?: Array<Record<string, unknown>> };
    } catch {
      const m = cleaned.match(/\{[\s\S]*\}/);
      if (m) {
        try {
          parsed = JSON.parse(m[0]) as { courses?: Array<Record<string, unknown>> };
        } catch {
          parsed = {};
        }
      }
    }
    const dayMap: Record<string, number> = { 月: 0, 火: 1, 水: 2, 木: 3, 金: 4, 土: 5, mon: 0, tue: 1, wed: 2, thu: 3, fri: 4, sat: 5 };
    const parseDay = (val: unknown): number => {
      if (typeof val === 'number' && Number.isFinite(val)) return Math.max(0, Math.min(5, Math.trunc(val)));
      const s = String(val ?? '').trim().toLowerCase();
      if (/^[0-5]$/.test(s)) return Number(s);
      for (const [k, idx] of Object.entries(dayMap)) {
        if (s.includes(k)) return idx;
      }
      return 0;
    };
    const inferCategory = (title: string): string => {
      if (/english|writing|英語|中国語|韓国語|ドイツ語|フランス語|語学/i.test(title)) return '外国語';
      if (/ゼミ|演習|必修|憲法|民法|刑法|アルゴリズム|マクロ経済/.test(title)) return '専門必修';
      if (/概論|入門|教養|社会|文化|データ/.test(title)) return '教養';
      return '専門選択';
    };
    const normalized = (Array.isArray(parsed.courses) ? parsed.courses : [])
      .map((r, idx) => {
        const title = String(r.raw_title ?? r.name ?? r.title ?? '')
          .replace(/\r?\n+/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        if (!title) return null;
        const span = Number(r.spanPeriods ?? r.span_periods ?? 1);
        const code = String(r.raw_code ?? r.course_code ?? '').trim();
        return {
          day: parseDay(r.day),
          period: Math.max(1, Math.min(6, Math.trunc(Number(r.period) || 1))),
          ...(Number.isFinite(span) && span > 1 ? { spanPeriods: Math.min(4, Math.trunc(span)) } : {}),
          name: title,
          room: String(r.raw_room ?? r.room ?? '').trim() || '未定',
          prof: String(r.raw_professor ?? r.prof ?? r.professor_name ?? '').trim() || '担当教員',
          credits: Math.max(1, Math.min(6, Number(r.credits) || 2)),
          category: inferCategory(title),
          colorIdx: idx % 8,
          ...(code ? { courseCode: code } : {}),
        };
      })
      .filter(Boolean);
    return new Response(
      JSON.stringify({ ok: true, model: aiResult.model, courses: normalized }),
      { headers: { ...CORS, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, courses: [], error: String(err) }), {
      status: 500,
      headers: { ...CORS, 'Content-Type': 'application/json' },
    });
  }
});
