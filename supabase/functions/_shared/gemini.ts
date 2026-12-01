export const GEMINI_FLASH_MODELS = [
  'gemini-3-flash-preview',
  'gemini-3.8-flash',
  'gemini-3.1-flash-lite',
] as const;

export async function fetchGeminiGenerateContent(
  apiKey: string,
  payload: Record<string, unknown>,
  preferredModels?: string[]
): Promise<{
  ok: boolean;
  status: number;
  model: string;
  json: Record<string, unknown>;
  errorText?: string;
}> {
  const candidates = Array.from(
    new Set([...(preferredModels ?? []), ...GEMINI_FLASH_MODELS].filter(Boolean))
  );

  let lastStatus = 500;
  let lastError = 'Gemini request failed';
  let lastModel = candidates[0] ?? GEMINI_FLASH_MODELS[0];

  for (const model of candidates) {
    lastModel = model;
    try {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify(payload),
        }
      );

      if (resp.ok) {
        const json = (await resp.json()) as Record<string, unknown>;
        return { ok: true, status: resp.status, model, json };
      }

      lastStatus = resp.status;
      lastError = await resp.text();
      if ([404, 429, 500, 502, 503, 504].includes(resp.status)) {
        continue;
      }
      break;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  return {
    ok: false,
    status: lastStatus,
    model: lastModel,
    json: {},
    errorText: lastError.slice(0, 300),
  };
}
