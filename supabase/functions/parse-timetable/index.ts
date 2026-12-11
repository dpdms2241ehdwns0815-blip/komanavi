// Supabase Edge Function: Universal University Timetable Image Vision Parser
// Enforces unified quotas via public.reserve_ai_quota (10/day member, 5/day guest + Turnstile, 100/day guest IP, 1200/day & 10000/month global, BYOK unlimited)
// Deploy: npx supabase functions deploy parse-timetable
// Secrets: npx supabase secrets set GEMINI_API_KEY=... SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=...

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.46.1';
import { classifyByokGeminiError, isGeminiApiKeyLike } from '../_shared/aiPolicy.ts';
import {
  enforceGuestTurnstile,
  getEdgeQuotaCaps,
  reserveAiQuotaOrReject,
  resolveAiCallerContext,
} from '../_shared/aiQuota.ts';
import { fetchGeminiGenerateContent } from '../_shared/gemini.ts';
import { logStructured } from '../_shared/structuredLog.ts';
import {
  BASE_CORS_HEADERS,
  enforceRateLimitV10,
  jsonResponse,
} from '../_shared/security.ts';

const MAX_IMAGE_BASE64_LENGTH = 8_000_000;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: BASE_CORS_HEADERS });
  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, courses: [], code: 'METHOD_NOT_ALLOWED' }, 405, { Allow: 'POST, OPTIONS' });
  }

  try {
    const geminiKey = (Deno.env.get('GEMINI_API_KEY') ?? '').trim();
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ ok: false, courses: [], error: '時間割AI解析は現在ご利用いただけません。' }, 503);
    }

    if (Number(req.headers.get('content-length')) > MAX_IMAGE_BASE64_LENGTH + 4096) {
      return jsonResponse({ ok: false, courses: [], error: '画像サイズが上限を超えています。' }, 413);
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });
    const caller = await resolveAiCallerContext(req, admin);
    if (!caller.ok) return caller.response;

    const rawByokHeader = (req.headers.get('x-byok-gemini-key') ?? '').trim();
    const hasByokKey = rawByokHeader.length > 0;
    if (hasByokKey && !isGeminiApiKeyLike(rawByokHeader)) {
      return jsonResponse(
        {
          ok: false,
          courses: [],
          code: 'BYOK_INVALID_KEY',
          errorCode: 'BYOK_INVALID_KEY',
          error: 'Gemini APIキーの形式が無効です（AIza... / AQ....）。設定画面でキーを確認してください。',
        },
        401
      );
    }
    if (!hasByokKey && !geminiKey) {
      return jsonResponse({ ok: false, courses: [], error: '時間割AI解析は現在ご利用いただけません。' }, 503);
    }

    const turnstileBlocked = await enforceGuestTurnstile(caller);
    if (turnstileBlocked) return turnstileBlocked;

    if (!caller.isPrivileged) {
      const rlBlocked = await enforceRateLimitV10(
        admin,
        `rl:parse-timetable:${caller.actorKey}`,
        caller.actorType === 'guest' ? 6 : 10,
        60,
        '時間割AI解析の連続リクエスト上限に達しました。1分ほど待ってから再試行してください。'
      );
      if (rlBlocked) return rlBlocked;
    }

    const body = await req.json().catch(() => null);
    const imageDataUrl = body?.imageDataUrl;
    if (typeof imageDataUrl !== 'string' || imageDataUrl.length > MAX_IMAGE_BASE64_LENGTH + 32) {
      return jsonResponse({ ok: false, courses: [], error: '対応する形式・サイズの画像を選んでください。' }, 400);
    }
    const match = imageDataUrl.match(
      /^data:(image\/(?:jpeg|jpg|png|webp))(?:;[^;]*)?;base64,([A-Za-z0-9+/=\s]+)$/i
    );
    if (!match) {
      return jsonResponse({ ok: false, courses: [], error: 'JPEG・PNG・WebPの画像を選んでください。' }, 400);
    }

    const caps = getEdgeQuotaCaps();
    let quotaRemaining: number | undefined;
    if (!hasByokKey) {
      const quotaRes = await reserveAiQuotaOrReject(admin, caller, 'parse-timetable', caps);
      if (!quotaRes.ok) return quotaRes.response;
      if (typeof quotaRes.quota.remaining === 'number') {
        quotaRemaining = quotaRes.quota.remaining;
      }
    }
    const activeApiKey = hasByokKey ? rawByokHeader : geminiKey;

    const rawMime = match[1].toLowerCase();
    const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
    const base64Data = match[2].replace(/\s+/g, '');
    const prompt = [
      '日本の大学履修時間割画像から講義セルをJSON形式で抽出してください。',
      '出力は必ず {"courses":[{"day":0,"period":1,"spanPeriods":1,"raw_title":"科目名","raw_professor":"教員名","raw_room":"教室","raw_code":"科目コード","credits":2}]} のJSONオブジェクトのみとしてください。',
      'day: 0=月,1=火,2=水,3=木,4=金,5=土 / period: 1..6 / 連続コマはspanPeriods=2..4。',
      '空欄や履修なしセルは出力せず、折り返された科目名は1つのraw_titleに連結し、教員はraw_professor、教室はraw_room、科目コードはraw_codeに分離してください。',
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

    const contents = [
      {
        parts: [
          { text: prompt },
          { inlineData: { mimeType, data: base64Data } },
        ],
      },
    ];
    let aiResult = await fetchGeminiGenerateContent(
      activeApiKey,
      {
        contents,
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema,
          temperature: 0,
          maxOutputTokens: 4096,
        },
      },
      ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite'],
      {
        fastTier: true,
        strictModelList: true,
        fallbackOn404: true,
        fallbackModels: ['gemini-3-flash-preview', 'gemini-3.1-flash-lite-preview'],
        retryTransient: true,
        timeoutMs: 9000,
      }
    );

    if (!aiResult.ok && aiResult.status === 400 && !aiResult.isAuthError) {
      // Retry without responseSchema in case schema constraints triggered a 400 on the endpoint
      aiResult = await fetchGeminiGenerateContent(
        activeApiKey,
        {
          contents,
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0,
            maxOutputTokens: 4096,
          },
        },
        ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite'],
        {
          fastTier: true,
          strictModelList: true,
          fallbackOn404: true,
          fallbackModels: ['gemini-3-flash-preview', 'gemini-3.1-flash-lite-preview'],
          retryTransient: true,
          timeoutMs: 9000,
        }
      );
    }

    if (!aiResult.ok) {
      logStructured('warn', 'timetable_parse_provider_failed', {
        requestType: 'timetable_parse', httpStatus: aiResult.status, provider: 'gemini', count: 1,
      });
      if (hasByokKey) {
        const mapped = classifyByokGeminiError(aiResult.status, aiResult.errorText ?? '');
        return jsonResponse(
          {
            ok: false,
            code: mapped.errorCode,
            errorCode: mapped.errorCode,
            courses: [],
            error: mapped.messageJp,
          },
          mapped.httpStatus
        );
      }
      if (aiResult.status === 429) {
        return jsonResponse({
          ok: false,
          code: 'GEMINI_RATE_LIMIT',
          courses: [],
          model: aiResult.model,
          error: 'AI解析リクエストが集中しています（Gemini API制限）。30秒ほど待ってから再試行してください。',
        }, 429);
      }
      if (aiResult.status === 503) {
        return jsonResponse({
          ok: false,
          code: 'GEMINI_UNAVAILABLE',
          courses: [],
          model: aiResult.model,
          error: '現在Gemini AIサーバーが一時的に混雑しています（HTTP 503）。数秒おいて再試行してください。',
        }, 503);
      }
      return jsonResponse({
          ok: false,
          courses: [],
          model: aiResult.model,
          error: `時間割AI解析エラー (HTTP ${aiResult.status}): しばらくしてから再試行してください。`,
        }, 502);
    }

    const aiJson = aiResult.json as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    const raw = aiJson.candidates?.[0]?.content?.parts?.[0]?.text ?? '{}';
    const cleaned = raw.replace(/```(?:json)?\s*|```/gi, '').trim();
    const extractCourseRows = (text: string): Array<Record<string, unknown>> => {
      const pickList = (val: unknown): Array<Record<string, unknown>> | null => {
        if (Array.isArray(val)) return val.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'));
        if (val && typeof val === 'object' && Array.isArray((val as { courses?: unknown }).courses)) {
          return ((val as { courses: unknown[] }).courses).filter(
            (x): x is Record<string, unknown> => Boolean(x && typeof x === 'object')
          );
        }
        return null;
      };
      try {
        const direct = pickList(JSON.parse(text));
        if (direct) return direct;
      } catch {
        // fallback below
      }
      const objMatch = text.match(/\{[\s\S]*\}/);
      if (objMatch) {
        try {
          const inner = pickList(JSON.parse(objMatch[0]));
          if (inner) return inner;
        } catch {
          // salvage partial objects
        }
      }
      const arrMatch = text.match(/\[[\s\S]*\]/);
      if (arrMatch) {
        try {
          const inner = pickList(JSON.parse(arrMatch[0]));
          if (inner) return inner;
        } catch {
          // salvage partial objects
        }
      }
      const salvaged: Array<Record<string, unknown>> = [];
      let depth = 0;
      let start = -1;
      let inStr = false;
      let esc = false;
      const arrIdx = text.indexOf('[');
      const scanFrom = arrIdx >= 0 ? arrIdx + 1 : 0;
      for (let i = scanFrom; i < text.length; i++) {
        const ch = text[i];
        if (inStr) {
          if (esc) esc = false;
          else if (ch === '\\') esc = true;
          else if (ch === '"') inStr = false;
          continue;
        }
        if (ch === '"') { inStr = true; continue; }
        if (ch === '{') { if (depth === 0) start = i; depth++; }
        else if (ch === '}') {
          depth--;
          if (depth === 0 && start >= 0) {
            try {
              const obj = JSON.parse(text.slice(start, i + 1)) as Record<string, unknown>;
              if (obj && typeof obj === 'object' && (obj.raw_title || obj.title || obj.name)) salvaged.push(obj);
            } catch {
              // ignore malformed fragment
            }
            start = -1;
          } else if (depth < 0) {
            depth = 0;
            start = -1;
          }
        }
      }
      return salvaged;
    };
    const courseRows = extractCourseRows(cleaned);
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
    const parsePeriod = (val: unknown): number => {
      if (typeof val === 'number' && Number.isFinite(val)) return Math.max(1, Math.min(6, Math.trunc(val)));
      const digits = String(val ?? '').replace(/[^\d]/g, '');
      const num = digits ? parseInt(digits[0], 10) : 1;
      return Math.max(1, Math.min(6, Number.isFinite(num) ? num : 1));
    };
    const inferCategory = (title: string): string => {
      if (/english|writing|英語|中国語|韓国語|ドイツ語|フランス語|語学/i.test(title)) return '外国語';
      if (/ゼミ|演習|必修|憲法|民法|刑法|アルゴリズム|マクロ経済/.test(title)) return '専門必修';
      if (/概論|入門|教養|社会|文化|データ/.test(title)) return '教養';
      return '専門選択';
    };
    const normalized = courseRows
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
          period: parsePeriod(r.period),
          ...(Number.isFinite(span) && span > 1 ? { spanPeriods: Math.min(4, Math.trunc(span)) } : {}),
          name: title,
          room: String(r.raw_room ?? r.room ?? '').trim() || '未定',
          prof: String(r.raw_professor ?? r.prof ?? r.professor ?? r.professor_name ?? '').trim() || '担当教員',
          credits: Math.max(1, Math.min(6, Number(r.credits) || 2)),
          category: inferCategory(title),
          colorIdx: idx % 8,
          ...(code ? { courseCode: code } : {}),
        };
      })
      .filter(Boolean);
    return jsonResponse({
      ok: true,
      model: aiResult.model,
      billingSource: hasByokKey ? 'byok' : 'server',
      ...(typeof quotaRemaining === 'number' ? { quotaRemaining } : {}),
      courses: normalized,
    });
  } catch (error) {
    logStructured('error', 'timetable_parse_failed', {
      requestType: 'timetable_parse', errorCode: error instanceof Error ? error.name : 'UNKNOWN_ERROR', count: 1,
    });
    return jsonResponse({ ok: false, courses: [], error: '時間割AI解析中にエラーが発生しました。' }, 500);
  }
});
