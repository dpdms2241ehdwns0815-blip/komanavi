// Supabase Edge Function: Universal University Timetable Image Vision Parser
// Enforces 10 calls/day per user rate limit via public.consume_ai_daily_quota
// Deploy: npx supabase functions deploy parse-timetable
// Secrets: npx supabase secrets set GEMINI_API_KEY=... SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=...

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.46.1';
import { fetchGeminiGenerateContent } from '../_shared/gemini.ts';
import { BASE_CORS_HEADERS, jsonResponse, verifySupabaseUserJwt } from '../_shared/security.ts';

const DAILY_LIMIT = 10;
const MAX_IMAGE_BASE64_LENGTH = 8_000_000;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: BASE_CORS_HEADERS });
  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, courses: [], code: 'METHOD_NOT_ALLOWED' }, 405, { Allow: 'POST, OPTIONS' });
  }

  try {
    const geminiKey = Deno.env.get('GEMINI_API_KEY') ?? '';
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    if (!geminiKey || !supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ ok: false, courses: [], error: '時間割AI解析は現在ご利用いただけません。' }, 503);
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });
    const auth = await verifySupabaseUserJwt(req, admin);
    if (!auth.ok) return auth.response;

    if (Number(req.headers.get('content-length')) > MAX_IMAGE_BASE64_LENGTH + 4096) {
      return jsonResponse({ ok: false, courses: [], error: '画像サイズが上限を超えています。' }, 413);
    }
    const body = await req.json().catch(() => null);
    const imageDataUrl = body?.imageDataUrl;
    if (typeof imageDataUrl !== 'string' || imageDataUrl.length > MAX_IMAGE_BASE64_LENGTH + 32) {
      return jsonResponse({ ok: false, courses: [], error: '対応する形式・サイズの画像を選んでください。' }, 400);
    }
    const match = imageDataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+=*)$/);
    if (!match) {
      return jsonResponse({ ok: false, courses: [], error: 'JPEG・PNG・WebPの画像を選んでください。' }, 400);
    }

    const isPrivileged = Boolean(auth.isInternalAdmin || auth.isMaster);
    if (!isPrivileged) {
      const { data: quota, error: quotaError } = await admin.rpc('consume_ai_daily_quota', {
        p_user_key: auth.userId,
        p_feature: 'parse-timetable',
        p_daily_limit: DAILY_LIMIT,
      });
      if (quotaError || typeof quota?.allowed !== 'boolean') {
        console.error('parse-timetable: quota unavailable', quotaError?.code ?? 'INVALID_QUOTA_RESPONSE');
        return jsonResponse({ ok: false, courses: [], error: 'AIの利用状況を確認できませんでした。時間をおいて再度お試しください。' }, 503);
      }
      if (!quota.allowed) {
        return jsonResponse({
          ok: false,
          code: 'DAILY_LIMIT_EXCEEDED',
          courses: [],
          remaining: 0,
          error: `本日のAI利用上限（1日${DAILY_LIMIT}回）に達しました。明日再試行するか、ご自身のAIキーをご利用ください。`,
        }, 429);
      }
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
      return jsonResponse({
          ok: false,
          courses: [],
          error: `時間割AI解析エラー (HTTP ${aiResult.status}): しばらくしてから再試行してください。`,
        }, 502);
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
    const normalized = (Array.isArray(parsed?.courses) ? parsed.courses : [])
      .map((r, idx) => {
        if (!r || typeof r !== 'object') return null;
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
    return jsonResponse({ ok: true, model: aiResult.model, courses: normalized });
  } catch (error) {
    console.error('parse-timetable: unhandled request error', error instanceof Error ? error.name : 'UnknownError');
    return jsonResponse({ ok: false, courses: [], error: '時間割AI解析中にエラーが発生しました。' }, 500);
  }
});
