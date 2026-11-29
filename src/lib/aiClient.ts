import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import type { ByokAiProvider } from '@/types/komanavi';
import type { ParsedCourseDraft } from '@/lib/timetableParser';

export const GEMINI_FREE_KEY_URL = 'https://aistudio.google.com/apikey';
const APP_DEFAULT_GEMINI_KEY = process.env.NEXT_PUBLIC_GEMINI_API_KEY ?? '';

export interface ByokAiCapabilityItem {
  id: string;
  title: string;
  summary: string;
  advantage: string;
}

/**
 * Concrete value proposition when user links personal Gemini or OpenAI (ChatGPT) API key.
 */
export const USER_BYOK_AI_CAPABILITIES: ByokAiCapabilityItem[] = [
  {
    id: 'pass_strategy',
    title: '1. 個別シラバス × 欠席回数ベースのF回避・A+攻略コーチ',
    summary: '履修中科目の評価比率・欠席状況・過去出題傾向を統合し、試験までの逆算スケジュールを自動生成。',
    advantage: 'アプリ側課金ゼロ・手持ちの無料枠/従量キーで無制限に相談可能。',
  },
  {
    id: 'report_outline',
    title: '2. 課題レポート構成・参考文献・論点整理ジェネレーター',
    summary: 'シラバス基準や指定文字数に合わせて、序論〜本論〜結論の論理構成と確認観点を即時提案。',
    advantage: '自分の専門講義の文脈を毎回入力し直す手間がゼロになります。',
  },
  {
    id: 'weekly_balance',
    title: '3. 週間時間割・空きコマ・CAP単位バランス自動診断',
    summary: '現在のPlan A〜Dの全科目・テスト重なり・負担偏りを分析し、最適な履修組み替えを提案。',
    advantage: '学期開始前の履修登録ミス・テスト日程集中を事前に防げます。',
  },
  {
    id: 'vision_timetable',
    title: '4. 時間割スクリーンショット Vision 高精度抽出',
    summary: '登録済みGemini Vision / GPT-4o-mini Visionを使って大学ポータル画像を直接解析・自動入力。',
    advantage: 'どの大学の時間割スクショ形式でも高い再現度で取り込めます。',
  },
];

export function detectByokProviderFromKey(key: string): ByokAiProvider | null {
  const k = key.trim();
  if (!k) return null;
  if (k.startsWith('sk-')) return 'openai';
  if (k.startsWith('AIza')) return 'gemini';
  return null;
}

export async function callUserByokAi(params: {
  provider: ByokAiProvider;
  apiKey: string;
  systemPrompt: string;
  userPrompt: string;
}): Promise<{ ok: boolean; text?: string; modelUsed?: string; error?: string }> {
  const key = params.apiKey.trim();
  if (!key) {
    return { ok: false, error: 'APIキーが未設定です。マイページ → AI API連携から設定できます。' };
  }

  try {
    if (params.provider === 'openai') {
      const resp = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          messages: [
            { role: 'system', content: params.systemPrompt },
            { role: 'user', content: params.userPrompt },
          ],
          temperature: 0.4,
        }),
      });
      const json = (await resp.json()) as {
        choices?: { message?: { content?: string } }[];
        error?: { message?: string };
      };
      const text = json.choices?.[0]?.message?.content?.trim();
      if (text) return { ok: true, text, modelUsed: 'OpenAI GPT-4o-mini' };
      return { ok: false, error: json.error?.message ?? 'OpenAI APIから有効な応答を取得できませんでした' };
    }

    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(
        key
      )}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: params.systemPrompt }] },
          contents: [{ parts: [{ text: params.userPrompt }] }],
        }),
      }
    );
    const json = (await resp.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
      error?: { message?: string };
    };
    const text = json.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    if (text) return { ok: true, text, modelUsed: 'Google Gemini 2.5 Flash' };
    return { ok: false, error: json.error?.message ?? 'Gemini APIから有効な応答を取得できませんでした' };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'ネットワーク接続に失敗しました' };
  }
}

/**
 * Hybrid AI Generation Routing:
 * 1) If user has registered their own Gemini or ChatGPT API key -> generate & publish via USER key.
 * 2) Otherwise -> generate & publish via App Default Gemini API / Supabase `crawl-syllabus-tips`.
 */
export async function generateWithPreferredAi(params: {
  userProvider?: ByokAiProvider;
  userApiKey?: string;
  systemPrompt: string;
  userPrompt: string;
}): Promise<{
  ok: boolean;
  text?: string;
  source: 'user-byok' | 'app-gemini' | 'local-fallback';
  attributionLabel: string;
  error?: string;
}> {
  const userKey = params.userApiKey?.trim() ?? '';
  if (userKey) {
    const provider = params.userProvider ?? detectByokProviderFromKey(userKey) ?? 'gemini';
    const res = await callUserByokAi({
      provider,
      apiKey: userKey,
      systemPrompt: params.systemPrompt,
      userPrompt: params.userPrompt,
    });
    if (res.ok && res.text) {
      return {
        ok: true,
        text: res.text,
        source: 'user-byok',
        attributionLabel: `${provider === 'openai' ? 'ユーザー登録ChatGPT' : 'ユーザー登録Gemini'} APIで生成・公開`,
      };
    }
    return {
      ok: false,
      source: 'local-fallback',
      attributionLabel: 'ローカル構造化要約',
      error: res.error,
    };
  }

  if (APP_DEFAULT_GEMINI_KEY) {
    const appRes = await callUserByokAi({
      provider: 'gemini',
      apiKey: APP_DEFAULT_GEMINI_KEY,
      systemPrompt: params.systemPrompt,
      userPrompt: params.userPrompt,
    });
    if (appRes.ok && appRes.text) {
      return {
        ok: true,
        text: appRes.text,
        source: 'app-gemini',
        attributionLabel: '公式Gemini APIで生成・公開',
      };
    }
  }

  return {
    ok: false,
    source: 'local-fallback',
    attributionLabel: '公式Gemini API連携待機 · ローカル構造化要約',
  };
}

export interface LiveCourseAiTipsResponse {
  ok: boolean;
  source?: 'cache' | 'syllabus' | 'rag_reviews' | 'batch_warmup' | 'pending';
  modelUsed?: string;
  summaryJp?: string;
  tags?: string[];
  aiStudyTips?: string[];
  sampleReview?: string;
  copyrightSafeNotice?: string;
  lastAiSyncedAt?: string;
  error?: string;
}

export async function fetchLiveCourseAiTips(
  courseId: string,
  forceRefresh = false
): Promise<LiveCourseAiTipsResponse> {
  if (!isSupabaseConfigured || !supabase || !courseId) {
    return { ok: false, error: 'Supabase設定または講義IDが不足しています' };
  }

  for (let attempt = 0; attempt < 3; attempt++) {
    const { data, error } = await supabase.functions.invoke('course-ai-tips', {
      body: { courseId, forceRefresh: forceRefresh && attempt === 0 },
    });

    if (error) {
      return { ok: false, error: error.message || 'course-ai-tips 呼び出しに失敗しました' };
    }

    const payload = data as {
      source?: LiveCourseAiTipsResponse['source'];
      modelUsed?: string;
      error?: string;
      data?: {
        summary_jp?: string;
        tags?: string[];
        ai_study_tips?: string[];
        sample_review?: string | null;
        model_name?: string;
        copyright_safe_notice?: string;
        last_ai_synced_at?: string;
      };
    } | null;

    if (payload?.source === 'pending') {
      await new Promise((r) => setTimeout(r, 2000));
      continue;
    }

    const tips = payload?.data?.ai_study_tips;
    if (Array.isArray(tips) && tips.length > 0) {
      return {
        ok: true,
        source: payload?.source ?? 'cache',
        modelUsed: payload?.modelUsed ?? payload?.data?.model_name ?? 'gemini-4-hydrogen',
        summaryJp: payload?.data?.summary_jp,
        tags: Array.isArray(payload?.data?.tags) ? payload.data.tags : undefined,
        aiStudyTips: tips,
        sampleReview: payload?.data?.sample_review ?? undefined,
        copyrightSafeNotice: payload?.data?.copyright_safe_notice,
        lastAiSyncedAt: payload?.data?.last_ai_synced_at,
      };
    }

    return { ok: false, error: payload?.error ?? 'AI対策データが空で返却されました' };
  }

  return { ok: false, source: 'pending', error: '別リクエストがAI対策を生成中です。数秒後に再度お試しください。' };
}

export async function generateAndPublishCourseTips(params: {
  courseId?: string;
  forceRefresh?: boolean;
  universityName: string;
  courseTitle: string;
  professor: string;
  evalBreakdown: string;
  userProvider?: ByokAiProvider;
  userApiKey?: string;
}): Promise<{
  tips: string[];
  attribution: string;
  source: 'user-byok' | 'app-gemini' | 'local-fallback';
  summaryJp?: string;
  tags?: string[];
  sampleReview?: string;
  modelName?: string;
  cacheSource?: string;
}> {
  const userKey = params.userApiKey?.trim() ?? '';
  if (!userKey && params.courseId && isSupabaseConfigured && supabase) {
    const live = await fetchLiveCourseAiTips(params.courseId, Boolean(params.forceRefresh));
    if (live.ok && live.aiStudyTips && live.aiStudyTips.length > 0) {
      const cacheLabel = live.source === 'cache' ? 'キャッシュ即時取得' : 'AI新規生成·DB保存';
      return {
        tips: live.aiStudyTips,
        attribution: `${live.modelUsed ?? 'Gemini 4'} · ${cacheLabel} (${live.aiStudyTips.length}項目)`,
        source: 'app-gemini',
        summaryJp: live.summaryJp,
        tags: live.tags,
        sampleReview: live.sampleReview,
        modelName: live.modelUsed,
        cacheSource: live.source,
      };
    }
  }

  if (userKey) {
    const provider = params.userProvider ?? detectByokProviderFromKey(userKey) ?? 'gemini';
    const prompt = `${params.universityName}「${params.courseTitle}」担当：${params.professor}、評価：${params.evalBreakdown}。著作権を侵害しない試験対策・履修攻略の要点を日本語3行のJSON {"aiStudyTips":["...","...","..."]} のみで出力してください。`;
    const userRes = await callUserByokAi({
      provider,
      apiKey: userKey,
      systemPrompt: '日本の大学生向け履修対策JSONアナライザーとして有効なJSONのみを返してください。',
      userPrompt: prompt,
    });
    if (userRes.ok && userRes.text) {
      try {
        const cleaned = userRes.text.replace(/```json\s*|```/gi, '').trim();
        const parsed = JSON.parse(cleaned) as { aiStudyTips?: string[] };
        if (Array.isArray(parsed.aiStudyTips) && parsed.aiStudyTips.length > 0) {
          return {
            tips: parsed.aiStudyTips,
            attribution: `ユーザー登録${provider === 'openai' ? 'ChatGPT' : 'Gemini'} APIで生成・登録公開`,
            source: 'user-byok',
          };
        }
      } catch {
        return {
          tips: userRes.text.split('\n').map((s) => s.replace(/^[-•\d.\s]+/, '').trim()).filter(Boolean).slice(0, 3),
          attribution: `ユーザー登録${provider === 'openai' ? 'ChatGPT' : 'Gemini'} APIで生成・登録公開`,
          source: 'user-byok',
        };
      }
    }
  }

  if (APP_DEFAULT_GEMINI_KEY) {
    const prompt = `${params.universityName}「${params.courseTitle}」担当：${params.professor}、評価：${params.evalBreakdown}。著作権を侵害しない履修・試験対策3箇条をJSON {"aiStudyTips":["...","...","..."]} のみで出力してください。`;
    const defRes = await callUserByokAi({
      provider: 'gemini',
      apiKey: APP_DEFAULT_GEMINI_KEY,
      systemPrompt: '日本の大学生向け履修対策JSONアナライザーとして有効なJSONのみを返してください。',
      userPrompt: prompt,
    });
    if (defRes.ok && defRes.text) {
      try {
        const cleaned = defRes.text.replace(/```json\s*|```/gi, '').trim();
        const parsed = JSON.parse(cleaned) as { aiStudyTips?: string[] };
        if (Array.isArray(parsed.aiStudyTips) && parsed.aiStudyTips.length > 0) {
          return {
            tips: parsed.aiStudyTips,
            attribution: '公式Gemini APIで生成・登録公開',
            source: 'app-gemini',
          };
        }
      } catch {
        // continue to Edge Function fallback
      }
    }
  }

  if (isSupabaseConfigured && supabase && params.courseId) {
    const live = await fetchLiveCourseAiTips(params.courseId, Boolean(params.forceRefresh));
    if (live.ok && live.aiStudyTips && live.aiStudyTips.length > 0) {
      return {
        tips: live.aiStudyTips,
        attribution: `${live.modelUsed ?? 'Gemini 4'} · course-ai-tips (${live.aiStudyTips.length}項目)`,
        source: 'app-gemini',
        summaryJp: live.summaryJp,
        tags: live.tags,
        sampleReview: live.sampleReview,
        modelName: live.modelUsed,
        cacheSource: live.source,
      };
    }
  }

  return {
    tips: [
      `${params.evalBreakdown}の配点比率を軸に、平常点・提出課題の締切管理を徹底すると評価が安定します。`,
      `公開シラバス上の到達目標キーワードを中心に、論点ごとの要点を3行で整理するのが有効です。`,
    ],
    attribution: '公開シラバス構造化サマリー · 登録公開済',
    source: 'local-fallback',
  };
}

export async function extractTimetableWithByokVision(params: {
  provider: ByokAiProvider;
  apiKey: string;
  imageDataUrl: string;
}): Promise<ParsedCourseDraft[] | null> {
  const key = params.apiKey.trim();
  const match = params.imageDataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!key || !match) return null;
  const mimeType = match[1];
  const base64Data = match[2];

  const instruction =
    'Extract all university timetable slots from this image. Return ONLY valid JSON array: [{"day":0..4,"period":1..5,"name":"...","room":"...","prof":"...","credits":2,"category":"専門選択"}]. day 0=Mon..4=Fri.';

  try {
    let raw = '';
    if (params.provider === 'openai') {
      const resp = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          messages: [
            {
              role: 'user',
              content: [
                { type: 'text', text: instruction },
                { type: 'image_url', image_url: { url: params.imageDataUrl } },
              ],
            },
          ],
          temperature: 0.1,
        }),
      });
      const json = (await resp.json()) as { choices?: { message?: { content?: string } }[] };
      raw = json.choices?.[0]?.message?.content ?? '';
    } else {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(
          key
        )}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  { text: instruction },
                  { inlineData: { mimeType, data: base64Data } },
                ],
              },
            ],
            generationConfig: { responseMimeType: 'application/json' },
          }),
        }
      );
      const json = (await resp.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
      raw = json.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
    }

    const cleaned = raw.replace(/```json\s*|```/gi, '').trim();
    const parsed = JSON.parse(cleaned) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    return parsed
      .map((item, idx): ParsedCourseDraft | null => {
        if (!item || typeof item !== 'object') return null;
        const r = item as Record<string, unknown>;
        if (!r.name) return null;
        return {
          day: Math.max(0, Math.min(4, Number(r.day) || 0)),
          period: Math.max(1, Math.min(5, Number(r.period) || 1)),
          name: String(r.name),
          room: String(r.room ?? '未定'),
          prof: String(r.prof ?? '担当教員'),
          credits: Math.max(1, Math.min(4, Number(r.credits) || 2)),
          category: '専門選択',
          colorIdx: idx % 8,
        };
      })
      .filter((x): x is ParsedCourseDraft => Boolean(x));
  } catch {
    return null;
  }
}
