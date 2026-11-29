import type { ByokAiProvider } from '@/types/komanavi';
import type { ParsedCourseDraft } from '@/lib/timetableParser';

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
