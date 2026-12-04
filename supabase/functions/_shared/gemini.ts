export const GEMINI_FLASH_MODELS = [
  'gemini-4-hydrogen',
  'gemini-4-argon',
  'gemini-3.5-flash-lite',
] as const;

export const GEMINI_ULTRAFAST_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-flash-lite-latest',
  'gemini-3.6-flash',
] as const;

function withFastThinkingConfig(
  model: string,
  payload: Record<string, unknown>,
  fastTier: boolean
): Record<string, unknown> {
  if (!fastTier) return payload;
  const gen =
    payload.generationConfig && typeof payload.generationConfig === 'object'
      ? (payload.generationConfig as Record<string, unknown>)
      : {};
  const supportsMinimal =
    model === 'gemini-3.5-flash-lite' ||
    model === 'gemini-flash-lite-latest' ||
    model === 'gemini-3.6-flash';
  return {
    ...payload,
    generationConfig: {
      ...gen,
      ...(supportsMinimal ? { thinkingConfig: { thinkingLevel: 'MINIMAL' } } : {}),
    },
  };
}

export async function fetchGeminiGenerateContent(
  apiKey: string,
  payload: Record<string, unknown>,
  preferredModels?: string[],
  options?: { fastTier?: boolean }
): Promise<{
  ok: boolean;
  status: number;
  model: string;
  json: Record<string, unknown>;
  errorText?: string;
}> {
  const fastTier = Boolean(options?.fastTier);
  const baseList = fastTier ? GEMINI_ULTRAFAST_MODELS : GEMINI_FLASH_MODELS;
  const candidates = Array.from(
    new Set([...(preferredModels ?? []), ...baseList].filter(Boolean))
  );

  let lastStatus = 500;
  let lastError = 'Gemini request failed';
  let lastModel = candidates[0] ?? baseList[0];

  for (const model of candidates) {
    lastModel = model;
    try {
      const requestBody = withFastThinkingConfig(model, payload, fastTier);
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify(requestBody),
        }
      );

      if (resp.ok) {
        const json = (await resp.json()) as Record<string, unknown>;
        return { ok: true, status: resp.status, model, json };
      }

      lastStatus = resp.status;
      lastError = await resp.text();
      if ([400, 404, 429, 500, 502, 503, 504].includes(resp.status)) {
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
