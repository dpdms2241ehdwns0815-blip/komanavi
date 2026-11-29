// Supabase Edge Function: Universal University Timetable Image Vision Parser
// Deploy: supabase functions deploy parse-timetable
// Secrets: GEMINI_API_KEY

import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });

  try {
    const { imageDataUrl } = (await req.json()) as { imageDataUrl?: string };
    const geminiKey = Deno.env.get('GEMINI_API_KEY') ?? '';

    if (!geminiKey || !imageDataUrl) {
      return new Response(JSON.stringify({ courses: [] }), {
        headers: { ...CORS, 'Content-Type': 'application/json' },
      });
    }

    const match = imageDataUrl.match(/^data:([^;]+);base64,(.+)$/);
    if (!match) {
      return new Response(JSON.stringify({ courses: [] }), {
        headers: { ...CORS, 'Content-Type': 'application/json' },
      });
    }

    const [, mimeType, base64Data] = match;
    const prompt = `この大学時間割スクリーンショットを読み取り、各講義スロットをJSONで返してください。
形式:
{"courses":[{"day":0,"period":1,"name":"講義名","room":"教室","prof":"担当教員","credits":2,"category":"教養|外国語|専門必修|専門選択|自由","colorIdx":0}]}
ルール: dayは月=0,火=1,水=2,木=3,金=4。periodは1..5。不明な教室は"未定"、教員は"担当教員"。`;

    const aiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(
        geminiKey
      )}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: prompt },
                { inlineData: { mimeType, data: base64Data } },
              ],
            },
          ],
          generationConfig: { responseMimeType: 'application/json' },
        }),
      }
    );

    const aiJson = (await aiRes.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    const raw = aiJson.candidates?.[0]?.content?.parts?.[0]?.text ?? '{"courses":[]}';
    const parsed = JSON.parse(raw);

    return new Response(JSON.stringify(parsed), {
      headers: { ...CORS, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(JSON.stringify({ courses: [], error: String(err) }), {
      status: 500,
      headers: { ...CORS, 'Content-Type': 'application/json' },
    });
  }
});
